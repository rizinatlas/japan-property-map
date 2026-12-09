import os,json,urllib.request
token=os.environ["CLOUDFLARE_D1_TOKEN"]
url="https://api.cloudflare.com/client/v4/accounts/bd16b43b16df771bf4372649587c9571/d1/database/5420d8a0-0148-4e2e-8330-da6b731269fd/query"
def query(sql,params):
    req=urllib.request.Request(url,data=json.dumps({"sql":sql,"params":params}).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST")
    with urllib.request.urlopen(req,timeout=45) as r:d=json.load(r)
    if not d.get("success"):raise RuntimeError("D1 query failed")
    return d["result"][0]
query("CREATE TABLE IF NOT EXISTS rental_observations(day TEXT,source TEXT,listing_id TEXT,name TEXT,address TEXT,rent INTEGER,management INTEGER,area REAL,layout TEXT,built TEXT,structure TEXT,access TEXT,url TEXT,PRIMARY KEY(day,source,listing_id))",[])
data=json.load(open("rental-candidates.json",encoding="utf-8"));saved=0
source=data.get("source","NIFTY")
if source not in ("NIFTY","SUUMO"):raise ValueError("invalid source")
for r in data["rows"]:
    if len(r)!=11 or not 0<r[3]+r[4]<=100000 or r[3]<=0 or r[4]<0 or not 35<=r[5]<=60 or r[6] not in ("2K","2DK","2LDK"):continue
    result=query("INSERT OR IGNORE INTO rental_observations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",[data["day"],source,*r])
    saved+=result.get("meta",{}).get("changes",0)
print("Saved",saved)
