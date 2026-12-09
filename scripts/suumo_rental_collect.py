import urllib.request,urllib.error,urllib.robotparser,re,time,json,datetime,unicodedata
from bs4 import BeautifulSoup
from urllib.parse import urljoin,urlparse
BASE="https://suumo.jp"
AGENT="JapanPropertyMapResearch/0.1"
REGIONS="tokyo saitama kanagawa chiba ibaraki gunma tochigi yamanashi".split()
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=25) as r:
        return r.read(4000000).decode("utf-8",errors="replace")
def norm(s):return unicodedata.normalize("NFKC",s).strip()
def yen(s):
    s=norm(s).replace(",","")
    if s in ("-","なし","無"):return 0
    m=re.fullmatch(r"(\d+(?:\.\d+)?)(万円|円)",s)
    return round(float(m[1])*(10000 if m[2]=="万円" else 1)) if m else None
def parse(body,url):
    soup=BeautifulSoup(body,"html.parser")
    def txt(el,sel):
        x=el.select_one(sel);return norm(x.get_text(" ",strip=True)) if x else ""
    for c in soup.select(".cassetteitem"):
        name=txt(c,".cassetteitem_content-title");address=txt(c,".cassetteitem_detail-col1");access=txt(c,".cassetteitem_detail-col2");built=txt(c,".cassetteitem_detail-col3")
        for rent_node in c.select(".cassetteitem_price--rent"):
            r=rent_node.find_parent("tr")
            if r is None:continue
            rent=yen(txt(r,".cassetteitem_price--rent"));fee=yen(txt(r,".cassetteitem_price--administration"));layout=txt(r,".cassetteitem_madori");a=re.match(r"[\d.]+",txt(r,".cassetteitem_menseki"))
            link=next((x.get("href") for x in r.select("a[href]") if re.search(r"/chintai/bc_\d+/",x.get("href",""))),None)
            if not link:
                raw=str(r)
                match=re.search(r"/chintai/bc_(\d+)/?",raw)
                if match:link="/chintai/bc_"+match[1]+"/"
            if not link:
                parent=r.find_parent("tbody")
                if parent:
                    links=list(dict.fromkeys(x.get("href") for x in parent.select("a[href]") if re.search(r"/chintai/bc_\d+/",x.get("href",""))))
                    if len(links)==1:link=links[0]
            if "sc_ome/" in url and not link and rent and fee is not None and rent+fee<=100000 and layout in ("2K","2DK","2LDK"):
                print("ROW HTML",str(r)[:10000],flush=True)
                print("NEXT ROW",str(r.find_next_sibling("tr"))[:4000],flush=True)
                print("PARENT ATTRS",repr(r.find_parent("tbody").attrs if r.find_parent("tbody") else {}),flush=True)
            if not(name and address and link and rent is not None and fee is not None and 0<rent and rent+fee<=100000 and a and 35<=float(a[0])<=60 and layout in ("2K","2DK","2LDK")):continue
            yield [re.search(r"bc_(\d+)",link)[1],name,address,rent,fee,float(a[0]),layout,built,None,access,urljoin(url,link)]
def main():
    rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
    rows=[];seen=set();deadline=time.monotonic()+1800
    for region in REGIONS:
        root=BASE+"/chintai/"+region+"/"
        if not rp.can_fetch(AGENT,root):continue
        try:body=get(root)
        except urllib.error.HTTPError as e:
            print("HTTP",e.code,root)
            if e.code==404:continue
            break
        cities=list(dict.fromkeys(re.findall(r"/chintai/"+region+r"/sc_[a-z0-9_]+/",body)))
        if region=="tokyo":cities=sorted(cities,key=lambda x:0 if "sc_ome/" in x else 1)
        print(region,"cities",len(cities),flush=True)
        for path in cities[:5]:
            if time.monotonic()>deadline:return rows
            url=urljoin(BASE,path)
            if not rp.can_fetch(AGENT,url):continue
            time.sleep(5)
            try:body=get(url)
            except urllib.error.HTTPError as e:print("HTTP",e.code);return rows
            for r in parse(body,url):
                if r[0] not in seen:seen.add(r[0]);rows.append(r)
            print(path,"cumulative candidates",len(rows),flush=True)
    return rows
if __name__=="__main__":
    rows=main()
    with open("rental-candidates.json","w",encoding="utf-8") as f:json.dump({"day":datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat(),"rows":rows,"source":"SUUMO"},f,ensure_ascii=False)
    print("Candidates",len(rows),"partial coverage; structure, seismic and commute pending")
