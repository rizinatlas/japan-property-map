import urllib.request,urllib.error,urllib.robotparser,re,time,json,os,datetime,unicodedata
from urllib.parse import urljoin
from html.parser import HTMLParser
from bs4 import BeautifulSoup
BASE="https://myhome.nifty.com"
AGENT="JapanPropertyMapResearch/0.1"
REGIONS="tokyo saitama kanagawa chiba ibaraki gunma tochigi yamanashi".split()
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=25) as r:
        return r.read(4000000).decode("utf-8",errors="replace")
class Visible(HTMLParser):
    def __init__(self):super().__init__();self.parts=[];self.hidden=0
    def handle_starttag(self,t,a):
        if t in ("script","style"):self.hidden+=1
    def handle_endtag(self,t):
        if t in ("script","style"):self.hidden=max(0,self.hidden-1)
    def handle_data(self,d):
        if not self.hidden and d.strip():self.parts.append(unicodedata.normalize("NFKC",d.strip()))
def yen(s):
    s=s.replace(",","").strip()
    if s in ("無","なし","0円"):return 0
    m=re.fullmatch(r"(\d+(?:\.\d+)?)(万円|円)",s)
    return round(float(m[1])*(10000 if m[2]=="万円" else 1)) if m else None
def extract(doc,url):
    v=Visible();v.feed(doc);p=v.parts
    def after(k):
        return next((p[i+1] for i,x in enumerate(p[:-1]) if x==k),"")
    for i,x in enumerate(p[:-5]):
        if x!="賃料":continue
        rent=yen(p[i+1]);fee=yen(re.sub(r"^\+\s*管理費等\s*","",p[i+2]))
        if rent is None or fee is None or rent<=0 or rent+fee>100000 or p[i+3]!="間取り":continue
        layout=p[i+4];a=re.search(r"専有面積\s*[:：]\s*([\d.]+)",p[i+5])
        if not a or layout not in ("2K","2DK","2LDK") or not 35<=float(a[1])<=60:continue
        structure=after("建物構造");built=after("築年月")
        if not re.match(r"^(RC|SRC)\b",structure):continue
        date=re.search(r"(\d{4})年(\d{1,2})月",built)
        if not date or int(date[1])*12+int(date[2])<1981*12+6:continue
        try:
            j=p.index("所在地");k=p.index("交通",j+1);address="".join(p[j+1:k]);access=" ".join(p[k+1:p.index("築年月",k+1)])
        except ValueError:continue
        if not address or not access:continue
        name=""
        m=re.search(r'"mh_d_propertyBuildingName"\s*:\s*("(?:\\.|[^"\\])*")',doc)
        if m:
            try:name=json.loads(m[1]) or ""
            except ValueError:pass
        if not name:name=address+" "+layout
        return [url.rstrip("/").split("detail_")[-1],name,address,rent,fee,float(a[1]),layout,built,structure,access,url]
def prefilter(body,region):
    soup=BeautifulSoup(body,"html.parser")
    pattern=re.compile(r"^/rent/"+region+r"/[a-z0-9_]+/detail_[a-f0-9]+/$")
    decisions={}
    for a in soup.select("a[href]"):
        path=a.get("href","").split("?")[0]
        if not pattern.fullmatch(path):continue
        row=a.find_parent("tbody")
        decision=None
        if row and len({x.get("href","").split("?")[0] for x in row.select("a[href]") if pattern.fullmatch(x.get("href","").split("?")[0])})==1:
            tr=row.find("tr")
            cells=tr.find_all("td",recursive=False) if tr else []
            if len(cells)>=6:
                area_parts=cells[3].find_all("p",recursive=False)
                price_cell=tr.select_one("td.bukken-info-rent")
                price_parts=price_cell.find_all("p",recursive=False) if price_cell else []
                def clean(x):return re.sub(r"\s+","",unicodedata.normalize("NFKC",x.get_text(" ",strip=True)))
                if len(area_parts)==2 and len(price_parts)==2:
                    layout=clean(area_parts[0]);area=re.fullmatch(r"([\d.]+)m2",clean(area_parts[1]))
                    rent=yen(clean(price_parts[0]));fee_text=clean(price_parts[1]);fee=0 if fee_text=="不要" else yen(fee_text)
                    if area and rent is not None and re.fullmatch(r"[1-9](?:SLDK|SDK|LDK|DK|K|R)",layout):
                        decision=not (layout not in ("2K","2DK","2LDK") or not 35<=float(area[1])<=60 or rent>100000 or (fee is not None and rent+fee>100000))
        decisions.setdefault(path,[]).append(decision)
    return {path for path,ds in decisions.items() if ds and all(d is False for d in ds)}

def main():
    rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
    rows=[];seen=set();deadline=time.monotonic()+2400
    exhausted=set()
    for page in range(1,21):
      for region in REGIONS:
        if region in exhausted:continue
        if time.monotonic()>deadline:
            print('Time limit reached; coverage partial',flush=True);return rows
        url=BASE+"/rent/ct_mansion/"+region+"/search/"+(str(page)+"/" if page>1 else "")
        if not rp.can_fetch(AGENT,url):continue
        time.sleep(5)
        try:body=get(url)
        except urllib.error.HTTPError as e:
            print('listing HTTP',e.code,region,page,flush=True)
            if e.code==404 and page>1:exhausted.add(region);continue
            return rows
        links=list(dict.fromkeys(re.findall(r"/rent/"+region+r"/[a-z0-9_]+/detail_[a-f0-9]+/",body)))
        if not links:
            print('No internal detail links; coverage unverified',region,page,flush=True)
        excluded=prefilter(body,region)
        print(region,page,"links",len(links),"prefilter excluded",len(excluded),flush=True)
        for path in links:
            if time.monotonic()>deadline:return rows
            if path in excluded:continue
            u=urljoin(BASE,path)
            if u in seen or not rp.can_fetch(AGENT,u):continue
            seen.add(u);time.sleep(5)
            try:r=extract(get(u),u)
            except urllib.error.HTTPError as e:
                print("detail HTTP",e.code);return rows
            if r:rows.append(r);print("candidate",r[:8],flush=True)
    print('Page scan ended; full coverage not established',flush=True)
    return rows
if __name__=="__main__":
    rows=main()
    day=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat()
    with open("rental-candidates.json","w",encoding="utf-8") as f:json.dump({"day":day,"rows":rows},f,ensure_ascii=False)
    print("Candidates",len(rows),"coverage partial; seismic approval and commute unverified")
