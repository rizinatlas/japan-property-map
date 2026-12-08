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
    return {"source":provider,"source_ids":sorted(ids),"url":url,"fields":fields,"title":re.findall(r'<title[^>]*>(.*?)</title>',body,re.S)[:1],"status":"unverified"}
def main():
    rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
    target=BASE+"/chuko-mansion/sc_price-1000-less-buc/tokyo/search/"
    if not rp.can_fetch(AGENT,target): raise SystemExit("Listing disallowed")
    body=get(target)
    links=list(dict.fromkeys(re.findall(r'/chuko-mansion/tokyo/[a-z0-9_]+/detail_[a-f0-9]+/',body)))
    print("Discovered:",len(links))
    rows=[]
    for path in links[:8]:
        url=urljoin(BASE,path)
        if not rp.can_fetch(AGENT,url): continue
        time.sleep(3)
        try: row=extract(get(url),url)
        except urllib.error.HTTPError as e:
            print("HTTP",e.code);break
        if row: rows.append(row);print(json.dumps(row,ensure_ascii=False))
    print("Non-SUUMO previews:",len(rows))
    with open("nifty-preview.json","w",encoding="utf-8") as f: json.dump(rows,f,ensure_ascii=False,indent=2)
if __name__=="__main__": main()
