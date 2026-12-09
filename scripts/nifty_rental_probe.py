import urllib.request, urllib.error, urllib.robotparser, re
from urllib.parse import urljoin,urlparse
from html.parser import HTMLParser
BASE="https://myhome.nifty.com"
AGENT="JapanPropertyMapResearch/0.1"
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=25) as r:
        return r.status,r.url,r.read(2000000).decode("utf-8",errors="replace")
try:
    status,_,robots=get(BASE+"/robots.txt")
except Exception as e:
    print("robots unavailable:",e);raise SystemExit(1)
rp=urllib.robotparser.RobotFileParser();rp.parse(robots.splitlines())
class Links(HTMLParser):
    def __init__(self): super().__init__();self.links=[]
    def handle_starttag(self,tag,attrs):
        if tag=="a":
            href=dict(attrs).get("href")
            if href:self.links.append(href)
targets=[BASE+"/chuko-mansion/sc_price-1000-less-buc/tokyo/search/",BASE+"/rent/ct_mansion/tokyo/search/",BASE+"/rent/tokyo/"]
for url in targets:
    if not rp.can_fetch(AGENT,url):print("disallowed",url);continue
    try:
        status,final,body=get(url)
    except urllib.error.HTTPError as e:
        print("HTTP",e.code,url)
        if e.code in (403,429,503,530):break
        continue
    except Exception as e:print("error",url,e);continue
    print("HTTP",status,"URL",final,"length",len(body))
    print("fields",sorted(set(re.findall(r'"(mh_[A-Za-z0-9_]+)"\s*:',body)))[:100])
    parser=Links();parser.feed(body)
    links=sorted(set(urljoin(final,h) for h in parser.links if "/rent/" in h or "/chuko-mansion/" in h))
    print("links",links[:30])
    print("labels",{k:body.count(k) for k in ["賃料","管理費","共益費","敷金","礼金","専有面積","販売価格"]})
    import time;time.sleep(5)
