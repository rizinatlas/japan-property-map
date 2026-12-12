import json
from rental_d1 import query,chunks
query("CREATE TABLE IF NOT EXISTS rental_observations(day TEXT,source TEXT,listing_id TEXT,name TEXT,address TEXT,rent INTEGER,management INTEGER,area REAL,layout TEXT,built TEXT,structure TEXT,access TEXT,url TEXT,PRIMARY KEY(day,source,listing_id))",[])
data=json.load(open("rental-candidates.json",encoding="utf-8"));saved=0
source=data.get("source","NIFTY")
if source not in ("NIFTY","SUUMO"):raise ValueError("invalid source")
valid=[]
for r in data["rows"]:
    if len(r)!=11 or not 0<r[3]+r[4]<=100000 or r[3]<=0 or r[4]<0 or not 35<=r[5]<=60 or r[6] not in ("2K","2DK","2LDK"):continue
    valid.append([data["day"],source,*r])
for batch in chunks(valid,7):
    result=query("INSERT OR IGNORE INTO rental_observations VALUES "+",".join(["("+",".join(["?"]*13)+")"]*len(batch)),[v for row in batch for v in row])
    saved+=result.get("meta",{}).get("changes",0)
print("Saved",saved)
