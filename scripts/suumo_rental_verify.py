import os,json,urllib.request,urllib.error,urllib.robotparser,time,re
from suumo_rental_collect import verify_structure,BASE,AGENT,get
from rental_d1 import query as d1_query
from rental_d1 import chunks
def query(sql,params=()):
    return d1_query(sql,params).get('results',[])
rp=urllib.robotparser.RobotFileParser();rp.parse(get(BASE+"/robots.txt").splitlines())
rows=query("SELECT listing_id,url FROM rental_observations WHERE source='SUUMO' AND structure IS NULL GROUP BY listing_id LIMIT 100")
saved=0
pending=[]
def flush():
    global saved
    if not pending:return
    values=','.join(['(?,?,?)']*len(pending))
    d1_query('WITH updates(id,structure,built) AS (VALUES '+values+') UPDATE rental_observations SET structure=(SELECT u.structure FROM updates u WHERE u.id=listing_id),built=COALESCE((SELECT u.built FROM updates u WHERE u.id=listing_id),built) WHERE source=\'SUUMO\' AND listing_id IN (SELECT id FROM updates)',[v for row in pending for v in row])
    saved+=len(pending)
    pending.clear()
for r in rows:
    if not re.fullmatch(r"https://suumo\.jp/chintai/(?:jnc|bc)_\d+/?",r["url"]):continue
    row=[None]*11;row[10]=r["url"]
    try:row=verify_structure(row,rp)
    except urllib.error.HTTPError as e:
        print("HTTP",e.code)
        if e.code in (403,429,503):break
        continue
    if row[8]:
        pending.append((r['listing_id'],row[8],row[7]))
        if len(pending)>=20:flush()
        print(r["listing_id"],row[8],row[7],flush=True)
flush()
print("Verified",saved,"of",len(rows))
