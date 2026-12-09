import urllib.request,urllib.robotparser,urllib.error,time
from bs4 import BeautifulSoup
BASE="https://suumo.jp"
AGENT="JapanPropertyMapResearch/0.1"
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=25) as r:return r.read(4000000).decode("utf-8",errors="replace")
rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
for path in ["/chintai/jnc_000111651462/","/chintai/jnc_000111516553/","/chintai/jnc_000111090333/"]:
    url=BASE+path
    if not rp.can_fetch(AGENT,url):print("disallowed",url);continue
    time.sleep(5)
    try:doc=get(url)
    except urllib.error.HTTPError as e:
        print("HTTP",e.code,url)
        if e.code in (403,429,503):break
        continue
    soup=BeautifulSoup(doc,"html.parser")
    print("DETAIL",url)
    for tag in soup.select("th,dt"):
        label=tag.get_text(" ",strip=True)
        if any(k in label for k in ("構造","築年月","建築確認","種別")):
            sibling=tag.find_next_sibling()
            print("FIELD",label,repr(sibling.get_text(" ",strip=True) if sibling else None))
