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

    if "/rent/ct_mansion/" in final:
        from collections import Counter
        rentlinks=[urljoin(final,h) for h in parser.links if urlparse(urljoin(final,h)).netloc=="myhome.nifty.com" and "/rent/" in urlparse(urljoin(final,h)).path]
        print("rental detail candidates",list(dict.fromkeys(h for h in rentlinks if re.search(r"detail|bukken|[a-f0-9]{24,}",h,re.I)))[:30])
        print("rental path patterns",Counter(re.sub(r"[a-f0-9]{16,}","ID",urlparse(h).path) for h in rentlinks).most_common(20))
        for label in ["賃料","管理費","専有面積","間取り"]:
            matches=list(re.finditer(label,body))
            for m in matches[1:3]:print("HTML",label,body[max(0,m.start()-180):m.end()+350])
        candidates=list(dict.fromkeys(h for h in rentlinks if re.search(r"detail|bukken|[a-f0-9]{24,}",urlparse(h).path,re.I)))
        for detail in candidates[:2]:
            if not rp.can_fetch(AGENT,detail):continue
            time.sleep(5)
            try: status,actual,doc=get(detail)
            except urllib.error.HTTPError as e:
                print("detail HTTP",e.code);break
            print("detail",status,actual)
            print("structured fields",re.findall(r'"((?:mh_|rent_|property_)[A-Za-z0-9_]+)"\s*:\s*("(?:\\.|[^"\\])*"|[0-9.]+|null)',doc)[:80])
            for label in ["賃料","管理費","共益費","敷金","礼金","専有面積","間取り","建物構造","築年月","交通"]:
                for m in list(re.finditer(label,doc))[:2]:print("detail HTML",label,doc[max(0,m.start()-100):m.end()+300])
