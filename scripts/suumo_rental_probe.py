import urllib.request,urllib.error,urllib.robotparser,re,time
BASE="https://suumo.jp"
AGENT="JapanPropertyMapResearch/0.1"
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=25) as r:
        return r.status,r.url,r.read(4000000).decode("utf-8",errors="replace")
try:
    _,_,robots=get(BASE+"/robots.txt")
except Exception as e:
    print("robots unavailable",e);raise SystemExit(1)
rp=urllib.robotparser.RobotFileParser();rp.parse(robots.splitlines())
for path in ["/ms/chuko/tokyo/sc_ome/","/chintai/tokyo/","/chintai/tokyo/sc_ome/"]:
    url=BASE+path
    if not rp.can_fetch(AGENT,url):print("disallowed",url);continue
    try:status,final,body=get(url)
    except urllib.error.HTTPError as e:
        print("HTTP",e.code,url,"Retry-After",e.headers.get("Retry-After"));break
    print("HTTP",status,final,"length",len(body))
    print("classes",{k:body.count(k) for k in ["property_unit","cassetteitem","cassetteitem_price--rent","cassetteitem_price--administration","cassetteitem_madori","cassetteitem_menseki"]})
    print("city links",list(dict.fromkeys(re.findall(r"/chintai/tokyo/sc_[a-z0-9_]+/",body)))[:20])
    print("detail links",list(dict.fromkeys(re.findall(r"/chintai/bc_\d+/",body)))[:5])
    for k in ["cassetteitem_price--rent","cassetteitem_price--administration","cassetteitem_madori","cassetteitem_menseki","cassetteitem_detail-col3"]:
        m=re.search(k,body)
        if m:print(k,body[max(0,m.start()-80):m.end()+350])
    time.sleep(5)
