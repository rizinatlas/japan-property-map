import urllib.request,urllib.error,urllib.robotparser,re,time
from urllib.parse import urljoin
from html.parser import HTMLParser
BASE="https://myhome.nifty.com"
AGENT="JapanPropertyMapResearch/0.1"
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":AGENT}),timeout=25) as r:
        return r.read(4000000).decode("utf-8",errors="replace")
rp=urllib.robotparser.RobotFileParser()
rp.parse(get(BASE+"/robots.txt").splitlines())
url=BASE+"/rent/ct_mansion/tokyo/search/"
if not rp.can_fetch(AGENT,url):raise SystemExit("listing disallowed")
body=get(url)
links=list(dict.fromkeys(re.findall(r"/rent/tokyo/[a-z0-9_]+/detail_[a-f0-9]+/",body)))
print("detail links",len(links))
class Visible(HTMLParser):
    def __init__(self):super().__init__();self.parts=[];self.hidden=0
    def handle_starttag(self,t,a):
        if t in ("script","style"):self.hidden+=1
    def handle_endtag(self,t):
        if t in ("script","style"):self.hidden=max(0,self.hidden-1)
    def handle_data(self,d):
        if not self.hidden and d.strip():self.parts.append(d.strip())
for path in links[:3]:
    url=urljoin(BASE,path)
    print("detail policy",url,rp.can_fetch(AGENT,url),flush=True)
    if not rp.can_fetch(AGENT,url):continue
    time.sleep(5)
    try:doc=get(url)
    except urllib.error.HTTPError as e:
        print("detail HTTP",e.code);break
    print("detail bytes",len(doc))
    v=Visible();v.feed(doc)
    for i,s in enumerate(v.parts):
        if s.rstrip("：:") in ("賃料","管理費","管理費等","共益費","敷金","礼金","専有面積","間取り","建物構造","構造","築年月","交通","所在地","物件名"):
            print("LABEL",repr(v.parts[max(0,i-1):i+5]))
    print("structured keys",sorted(set(re.findall(r'"([A-Za-z_][A-Za-z0-9_]*(?:price|rent|fee|area|layout|traffic|building)[A-Za-z0-9_]*)"\s*:',doc,re.I)))[:100])
    print("title",re.findall(r"<title[^>]*>(.*?)</title>",doc,re.S)[:1])
