import os,json,re,unicodedata,urllib.request,datetime
token=os.environ["CLOUDFLARE_D1_TOKEN"]
url="https://api.cloudflare.com/client/v4/accounts/bd16b43b16df771bf4372649587c9571/d1/database/5420d8a0-0148-4e2e-8330-da6b731269fd/query"
def query(sql,params):
    req=urllib.request.Request(url,data=json.dumps({"sql":sql,"params":params}).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST")
    with urllib.request.urlopen(req,timeout=45) as r: d=json.load(r)
    if not d.get("success"): raise RuntimeError("D1 query failed")
    return d["result"][0]
day=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat()
rows=json.load(open("nifty-initial.json",encoding="utf-8"))
query("INSERT OR IGNORE INTO runs(week,complete) VALUES (?,0)",[day])
saved=skipped=0
norm=lambda x:unicodedata.normalize("NFKC",str(x or ""))
for r in rows:
    f=r.get("fields",{});source={"homes":"HOMES","athome":"ATHOME"}.get(r.get("source"))
    ids=r.get("source_ids",[]);price=f.get("mh_d_price_value");a=re.match(r"\d+(?:\.\d+)?",norm(f.get("mh_d_exclusive_area")));layout=norm(f.get("mh_d_room_layout"));built=norm(f.get("mh_d_building_date_and_age"));date=re.match(r"(\d{4})年(\d{1,2})月",built);structure=norm(f.get("mh_d_building_construction"));address=norm(f.get("mh_d_address"));name=norm((r.get("title") or [""])[0]).split("の中古マンションの詳細情報")[0]
    if not(source and len(ids)==1 and re.fullmatch(r"[A-Za-z0-9_-]{1,100}",ids[0]) and isinstance(price,int) and 0<price<=10000000 and a and 35<=float(a[0])<=60 and layout in ("2K","2DK","2LDK") and date and int(date[1])*12+int(date[2])>=1981*12+6 and re.match(r"^(SRC|RC)(\(|$)",structure) and address and name and re.fullmatch(r"https://myhome\.nifty\.com/chuko-mansion/[a-z0-9_]+/[a-z0-9_]+/detail_[a-f0-9]+/",r.get("url",""))):
        skipped+=1;continue
    identity=source+":"+ids[0]
    query("INSERT OR IGNORE INTO properties(identity_key,name,address) VALUES (?,?,?)",[identity,name,address])
    result=query("INSERT OR IGNORE INTO observations(week,property_id,source,listing_id,url,price,area,layout,built,fee,raw) SELECT ?,id,?,?,?,?,?,?,?,?,? FROM properties WHERE identity_key=?",[day,source,ids[0],r["url"],price,float(a[0]),layout,built,None,json.dumps(r,ensure_ascii=False),identity])
    saved+=result.get("meta",{}).get("changes",0)
print("Received:",len(rows),"Saved:",saved,"Skipped:",skipped)
