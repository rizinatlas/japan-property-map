import json,time
from pathlib import Path
from rental_d1 import query,chunks
p=Path("rental-progress.json")
if p.exists():
    urls=json.loads(p.read_text())
    for batch in chunks(urls,50):
        query("INSERT OR REPLACE INTO rental_crawl_progress VALUES "+",".join(["(?,?)"]*len(batch)),[v for url in batch for v in (url,int(time.time()))])
    print("Recorded successful pages",len(urls))
