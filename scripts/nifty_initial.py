import urllib.request, urllib.robotparser, urllib.error, re, json, html, time
from urllib.parse import urljoin
from html.parser import HTMLParser
BASE="https://myhome.nifty.com"
AGENT="JapanPropertyMapResearch/0.1"
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=20) as r:
        return r.read(4000000).decode("utf-8",errors="replace")
class Visible(HTMLParser):
    def __init__(self):
        super().__init__(); self.parts=[]; self.hidden=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"): self.hidden+=1
    def handle_endtag(self,tag):
        if tag in ("script","style"): self.hidden=max(0,self.hidden-1)
    def handle_data(self,data):
        if not self.hidden and data.strip(): self.parts.append(data.strip())
def extract(body,url):
    body=html.unescape(body)
    providers=set(re.findall(r'"mh_d_client_id"\s*:\s*"([^"]+)"',body))
    if len(providers)!=1: return None
    provider=providers.pop()
    if provider not in ("homes","athome"): return None
    v=Visible();v.feed(body)
    visible="\n".join(v.parts)
    ids=set(re.findall(r"LIFULL HOME'S物件番号[：:]\s*([A-Za-z0-9-]+)",visible)) if provider=="homes" else set(re.findall(r'data-buy-tracking-cv=["\'][^"\']*?\|\|athomef_([0-9]+)',body))
    fields={}
    for m in re.finditer(r'"(mh_d_[A-Za-z0-9_]+)"\s*:\s*("(?:\\.|[^"\\])*"|[0-9]+(?:\.[0-9]+)?|null)',body):
        k=m[1]
        if re.search(r'price|area|layout|address|madori|name|station|build|floor|traffic|access|fee|age',k,re.I) and not re.search(r'contact|shop|image|gallery|phone|client',k,re.I):
            try: fields[k]=json.loads(m[2])
            except ValueError: pass
    labels={"管理費","修繕積立金","所在階","建物構造","構造","建築確認日","建築確認年月日","設備","設備・条件","特徴","備考"}
    for i,part in enumerate(v.parts[:-1]):
        label=part.strip().rstrip("：:")
        if label not in labels: continue
        value=v.parts[i+1].strip()
        if value in labels or len(value)>500: continue
        if label in ("管理費","修繕積立金") and not re.fullmatch(r"[0-9０-９,.，．万円\s]+(?:[/／]月)?",value): continue
        fields.setdefault(label,value)
    return {"source":provider,"source_ids":sorted(ids),"url":url,"fields":fields,"title":re.findall(r'<title[^>]*>(.*?)</title>',body,re.S)[:1],"status":"unverified"}
def main():
    import unicodedata
    deadline=time.monotonic()+3300
    rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
    rows=[];seen=set()
    regions="tokyo saitama kanagawa chiba ibaraki gunma tochigi yamanashi".split()
    from urllib.parse import urlparse, parse_qs
    queues={r:[BASE+'/chuko-mansion/sc_price-1000-less-buc/'+r+'/search/'] for r in regions}
    visited=set()
    while any(queues.values()) and time.monotonic()<deadline:
      for region in regions:
        if not queues[region]: continue
        target=queues[region].pop(0)
        if target in visited: continue
        visited.add(target)
        if time.monotonic()>deadline: break
        if not rp.can_fetch(AGENT,target): continue
        try: body=get(target)
        except urllib.error.HTTPError as e:
            print(region,e.code)
            if e.code in (403,429): return
            continue
        for href in re.findall(r"""href=["\x27]([^"\x27]+)["\x27]""",body):
            u=urljoin(target,html.unescape(href)); p=urlparse(u); t=urlparse(target)
            if p.netloc==t.netloc and (p.path==t.path or re.fullmatch(re.escape("/chuko-mansion/sc_price-1000-less-buc/"+region+"/search/")+r"(?:page[_/-]?\d+/?)",p.path)) and (any(k.lower() in ("page","pageno","p") for k in parse_qs(p.query)) or p.path!=t.path) and u not in visited and u not in queues[region]: queues[region].append(u)
        links=list(dict.fromkeys(re.findall(r'/chuko-mansion/'+region+r'/[a-z0-9_]+/detail_[a-f0-9]+/',body)))
        print(region,"discovered",len(links),flush=True)
        for path in links:
            if time.monotonic()>deadline: break
            url=urljoin(BASE,path)
            if url in seen or not rp.can_fetch(AGENT,url): continue
            seen.add(url);time.sleep(5)
            try: row=extract(get(url),url)
            except urllib.error.HTTPError as e:
                print("HTTP",e.code)
                if e.code in (403,429): return
                continue
            if not row: continue
            f=row["fields"]
            norm=lambda x:unicodedata.normalize("NFKC",str(x))
            a=re.match(r'\d+(?:\.\d+)?',norm(f.get("mh_d_exclusive_area","")))
            price=f.get("mh_d_price_value",0)
            if not a or not isinstance(price,(int,float)) or not 0<price<=10000000 or not 35<=float(a.group())<=60 or norm(f.get("mh_d_room_layout","")) not in ("2K","2DK","2LDK"): continue
            rows.append(row)
            with open("nifty-initial.json","w",encoding="utf-8") as out: json.dump(rows,out,ensure_ascii=False,indent=2)
            print("candidate",row["source"],row["source_ids"],price,flush=True)
    print("Candidates:",len(rows),"detail pages:",len(seen),"listing pages:",len(visited),"remaining discovered pages:",sum(map(len,queues.values())),"coverage unverified")
if __name__=="__main__":
    with open("nifty-initial.json","w") as out: out.write("[]")
    main()
