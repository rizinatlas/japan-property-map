import os,urllib.request,urllib.error,urllib.robotparser,re,time,json,datetime,unicodedata
from bs4 import BeautifulSoup
from urllib.parse import urljoin,urlparse,parse_qs
from collections import deque
BASE="https://suumo.jp"
AGENT="JapanPropertyMapResearch/0.1"
REGIONS="tokyo saitama kanagawa chiba ibaraki gumma tochigi yamanashi".split()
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
            node=r.select_one('input[name="bc"][value]')
            listing_id=node.get("value","") if node else ""
            link=next((x.get("href") for x in r.select("a[href]") if re.fullmatch(r"/chintai/(?:jnc|bc)_\d+/?",x.get("href",""))),None)
            if not re.fullmatch(r"\d+",listing_id):continue
            if not(name and address and link and rent is not None and fee is not None and 0<rent and rent+fee<=100000 and a and 35<=float(a[0])<=60 and layout in ("2K","2DK","2LDK")):continue
            yield [listing_id,name,address,rent,fee,float(a[0]),layout,built,None,access,urljoin(url,link)]
def verify_structure(row,rp):
    url=row[10]
    if not rp.can_fetch(AGENT,url):return row
    time.sleep(5)
    soup=BeautifulSoup(get(url),"html.parser")
    fields={}
    for tag in soup.select("th,dt"):
        label=tag.get_text(" ",strip=True)
        sibling=tag.find_next_sibling()
        if sibling and label in ("構造","築年月","建物種別"):fields[label]=sibling.get_text(" ",strip=True)
    row[8]=fields.get("構造")
    if fields.get("築年月"):row[7]=fields["築年月"]
    return row

def main():
    rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
    rows=[];seen=set();deadline=time.monotonic()+1800;queues=[];visited=set();failed=[]
    endpoint="https://api.cloudflare.com/client/v4/accounts/bd16b43b16df771bf4372649587c9571/d1/database/5420d8a0-0148-4e2e-8330-da6b731269fd/query"
    def state(sql,params=[]):
        req=urllib.request.Request(endpoint,data=json.dumps({"sql":sql,"params":params}).encode(),headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_D1_TOKEN"],"Content-Type":"application/json"})
        with urllib.request.urlopen(req,timeout=30) as res:d=json.load(res)
        if not d.get("success"):raise RuntimeError("crawl state query failed")
        return d["result"][0].get("results",[])
    state("CREATE TABLE IF NOT EXISTS rental_crawl_progress(url TEXT PRIMARY KEY,last_success INTEGER NOT NULL)")
    prior={r["url"]:r["last_success"] for r in state("SELECT url,last_success FROM rental_crawl_progress")}
    completed=[]
    for region in REGIONS:
        root=BASE+"/chintai/"+region+"/"
        if not rp.can_fetch(AGENT,root):continue
        time.sleep(5)
        try:body=get(root)
        except urllib.error.HTTPError as e:
            print("HTTP",e.code,root)
            if e.code==404:failed.append(root);continue
            return rows
        cities=list(dict.fromkeys(re.findall(r"/chintai/"+region+r"/sc_[a-z0-9_]+/",body)))
        if region=="tokyo":cities=sorted(cities,key=lambda x:0 if "sc_ome/" in x else 1)
        queues.append(deque(sorted((urljoin(BASE,p) for p in cities),key=lambda u:prior.get(u,0))))
        print(region,"cities",len(cities),flush=True)
    while any(queues) and time.monotonic()<deadline:
        for q in queues:
            if not q or time.monotonic()>=deadline:continue
            url=q.popleft()
            if url in visited or not rp.can_fetch(AGENT,url):continue
            visited.add(url);time.sleep(5)
            try:body=get(url)
            except urllib.error.HTTPError as e:
                print("HTTP",e.code,url)
                if e.code==404:failed.append(url);continue
                return rows
            for r in parse(body,url):
                if r[0] not in seen:seen.add(r[0]);rows.append(r)
            soup=BeautifulSoup(body,"html.parser");base=urlparse(url)
            for a in soup.select("a[href]"):
                u=urlparse(urljoin(url,a["href"]));params=parse_qs(u.query)
                if u.netloc==base.netloc and u.path==base.path and set(params)=={"page"} and len(params["page"])==1 and params["page"][0].isdigit() and int(params["page"][0])>1:
                    target=u._replace(fragment="").geturl()
                    if target not in visited and target not in q:q.append(target)
            completed.append(url)
            with open('rental-progress.json','w') as f:json.dump(completed,f)
            print(url,"cumulative candidates",len(rows),flush=True)
    with open("rental-progress.json","w") as f:json.dump(completed,f)
    print("Coverage pages",len(visited),"pending",sum(map(len,queues)),"failed",failed,flush=True)
    return rows
if __name__=="__main__":
    rows=main()
    with open("rental-candidates.json","w",encoding="utf-8") as f:json.dump({"day":datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat(),"rows":rows,"source":"SUUMO"},f,ensure_ascii=False)
    print("Candidates",len(rows),"partial coverage; structure, seismic and commute pending")
