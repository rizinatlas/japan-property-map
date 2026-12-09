import os,json,time,urllib.request
from pathlib import Path
p=Path("rental-progress.json")
if p.exists():
    urls=json.loads(p.read_text())
    endpoint="https://api.cloudflare.com/client/v4/accounts/bd16b43b16df771bf4372649587c9571/d1/database/5420d8a0-0148-4e2e-8330-da6b731269fd/query"
    for url in urls:
        req=urllib.request.Request(endpoint,data=json.dumps({"sql":"INSERT OR REPLACE INTO rental_crawl_progress VALUES (?,?)","params":[url,int(time.time())]}).encode(),headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_D1_TOKEN"],"Content-Type":"application/json"})
        with urllib.request.urlopen(req,timeout=30) as r:d=json.load(r)
        if not d.get("success"):raise RuntimeError("progress save failed")
    print("Recorded successful pages",len(urls))
