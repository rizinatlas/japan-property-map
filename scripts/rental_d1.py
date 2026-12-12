import os,json,time,urllib.request,urllib.error
from email.utils import parsedate_to_datetime
URL="https://api.cloudflare.com/client/v4/accounts/bd16b43b16df771bf4372649587c9571/d1/database/5420d8a0-0148-4e2e-8330-da6b731269fd/query"
def query(sql,params=()):
    req=urllib.request.Request(URL,data=json.dumps({"sql":sql,"params":list(params)}).encode(),headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_D1_TOKEN"],"Content-Type":"application/json"})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req,timeout=45) as r:d=json.load(r)
            if not d.get("success"):raise RuntimeError("D1 query failed")
            return d["result"][0]
        except urllib.error.HTTPError as e:
            if e.code not in (429,502,503,504) or attempt==5:raise
            delay=15*2**attempt
            h=e.headers.get("Retry-After")
            if h:
                try:delay=max(delay,float(h))
                except ValueError:
                    try:delay=max(delay,parsedate_to_datetime(h).timestamp()-time.time())
                    except ValueError:pass
            print("D1 HTTP",e.code,"retry in",delay,"seconds",flush=True)
            time.sleep(delay)
def chunks(rows,n):
    for i in range(0,len(rows),n):yield rows[i:i+n]
