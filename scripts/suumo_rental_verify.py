import os,json,urllib.request,urllib.error,urllib.robotparser,time,re
from suumo_rental_collect import verify_structure,BASE,AGENT,get
token=os.environ["CLOUDFLARE_D1_TOKEN"]
endpoint="https://api.cloudflare.com/client/v4/accounts/bd16b43b16df771bf4372649587c9571/d1/database/5420d8a0-0148-4e2e-8330-da6b731269fd/query"
def query(sql,params=[]):
    req=urllib.request.Request(endpoint,data=json.dumps({"sql":sql,"params":params}).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=45) as r:d=json.load(r)
    if not d.get("success"):raise RuntimeError("D1 query failed")
    return d["result"][0].get("results",[])
rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
rows=query("SELECT listing_id,url FROM rental_observations WHERE source='SUUMO' AND structure IS NULL GROUP BY listing_id LIMIT 100")
saved=0
for r in rows:
    if not re.fullmatch(r"https://suumo\.jp/chintai/(?:jnc|bc)_\d+/?",r["url"]):continue
    row=[None]*11;row[10]=r["url"]
    try:row=verify_structure(row,rp)
    except urllib.error.HTTPError as e:
        print("HTTP",e.code)
        if e.code in (403,429,503):break
        continue
    if row[8]:
        query("UPDATE rental_observations SET structure=?,built=COALESCE(?,built) WHERE source='SUUMO' AND listing_id=?",[row[8],row[7],r["listing_id"]]);saved+=1
        print(r["listing_id"],row[8],row[7],flush=True)
print("Verified",saved,"of",len(rows))
