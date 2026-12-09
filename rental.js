export async function rentalInit(db){await db.prepare("CREATE TABLE IF NOT EXISTS rental_observations(day TEXT,source TEXT,listing_id TEXT,name TEXT,address TEXT,rent INTEGER,management INTEGER,area REAL,layout TEXT,built TEXT,structure TEXT,access TEXT,url TEXT,PRIMARY KEY(day,source,listing_id))").run()}
export async function rentalList(env){await rentalInit(env.DB);await env.DB.prepare("CREATE TABLE IF NOT EXISTS rental_metadata(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT,listing_id TEXT,station TEXT,train_min INTEGER,access_min INTEGER,transfers INTEGER,total_min INTEGER,retry_after INTEGER DEFAULT 0,UNIQUE(source,listing_id))").run();await env.DB.prepare("CREATE TABLE IF NOT EXISTS rental_coordinates(source TEXT,listing_id TEXT,lat REAL,lng REAL,precision TEXT,updated INTEGER,PRIMARY KEY(source,listing_id))").run();await env.DB.prepare("CREATE TABLE IF NOT EXISTS rental_station_positions(source TEXT,listing_id TEXT,lat REAL,lng REAL,PRIMARY KEY(source,listing_id))").run();return (await env.DB.prepare("SELECT o.*,CAST(julianday(date('now','+9 hours'))-julianday(o.day) AS INTEGER) AS days_since_seen,(SELECT MIN(h.day) FROM rental_observations h WHERE h.source=o.source AND h.listing_id=o.listing_id) AS first_seen,(SELECT h.rent+h.management FROM rental_observations h WHERE h.source=o.source AND h.listing_id=o.listing_id AND h.day<o.day ORDER BY h.day DESC LIMIT 1) AS previous_total,s.lat AS station_lat,s.lng AS station_lng,g.lat,g.lng,g.precision AS geo_precision,m.id,m.station,m.train_min,m.access_min,m.transfers,m.total_min FROM rental_observations o LEFT JOIN rental_station_positions s ON s.source=o.source AND s.listing_id=o.listing_id LEFT JOIN rental_metadata m ON m.source=o.source AND m.listing_id=o.listing_id LEFT JOIN rental_coordinates g ON g.source=o.source AND g.listing_id=o.listing_id AND g.updated>unixepoch()*1000-2592000000 WHERE o.day=(SELECT MAX(day) FROM rental_observations WHERE source=o.source AND listing_id=o.listing_id) AND o.rent+o.management<=100000 ORDER BY o.rent+o.management").all()).results}

const regions=['tokyo','saitama','kanagawa','chiba','ibaraki','gunma','tochigi','yamanashi'];
export async function rentalProbe(env,region){
 if(!regions.includes(region))throw Error('invalid region');
 const slug=region==='gunma'?'gumma':region; const url='https://suumo.jp/chintai/'+slug+'/';
 const cooldown=await rentalCooldown(env.DB,url);if(cooldown)return cooldown;
 const res=await fetch(url);if(!res.ok){await rentalBackoff(env.DB,url,res);return {http:res.status,links:[],saved:0,retryAfter:res.headers.get('Retry-After'),reason:'source unavailable; no listings inferred'}};
 const html=await res.text();const links=new Set();
 for(const m of html.matchAll(/href=["']([^"']+)["']/g)){try{const u=new URL(m[1],url);if(u.origin==='https://suumo.jp'&&new RegExp('^/chintai/'+slug+'/sc_[a-z0-9_]+/$').test(u.pathname)&&!u.search)links.add(u.href)}catch{}}
 return {http:res.status,links:[...links],saved:0};
}
export function rentalYen(v){const s=String(v||'').normalize('NFKC').replace(/[,\s]/g,'');if(s==='なし'||s==='0円')return 0;const m=s.match(/^(\d+(?:\.\d+)?)(万円|円)$/);return m?Math.round(Number(m[1])*(m[2]==='万円'?10000:1)):null}
export async function rentalCity(env,url){
 const u=new URL(url);if(u.origin!=='https://suumo.jp'||!/^\/chintai\/(tokyo|saitama|kanagawa|chiba|ibaraki|gumma|tochigi|yamanashi)\/sc_[a-z0-9_]+\/$/.test(u.pathname)||u.search)throw Error('invalid city');
 const cooldown=await rentalCooldown(env.DB,u.href);if(cooldown)return cooldown;
 const res=await fetch(u);if(!res.ok){await rentalBackoff(env.DB,u.href,res);return {http:res.status,saved:0,retryAfter:res.headers.get('Retry-After')}};
 const cards=[];let card=null,room=null;const capture=(selector,key,isRoom=false)=>({element(e){const obj=isRoom?room:card;if(!obj)return;obj[key]='';e.onEndTag(()=>obj[key]=String(obj[key]||'').trim());},text(t){const obj=isRoom?room:card;if(obj)obj[key]=(obj[key]||'')+t.text}});
 const rw=new HTMLRewriter().on('.cassetteitem',{element(e){card={rooms:[]};cards.push(card);e.onEndTag(()=>card=null)}}).on('.cassetteitem_content-title',capture('', 'name')).on('.cassetteitem_detail-col1',capture('','address')).on('.cassetteitem_detail-col2',capture('','access')).on('.cassetteitem_detail-col3',capture('','built')).on('.cassetteitem_other tbody tr',{element(e){if(!card)return;room={};card.rooms.push(room);e.onEndTag(()=>room=null)}}).on('.cassetteitem_price--rent',capture('','rent',true)).on('.cassetteitem_price--administration',capture('','management',true)).on('.cassetteitem_madori',capture('','layout',true)).on('.cassetteitem_menseki',capture('','area',true)).on('.cassetteitem_other a[href]',{element(e){if(room){const h=e.getAttribute('href');if(/\/chintai\/bc_\d+\//.test(h))room.url=new URL(h,u).href}}});
 await rw.transform(res).text();await rentalInit(env.DB);let saved=0,parsed=0;const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 for(const c of cards)for(const r of c.rooms){parsed++;const rent=rentalYen(r.rent),fee=rentalYen(r.management),area=Number(String(r.area||'').normalize('NFKC').match(/[\d.]+/)?.[0]),layout=String(r.layout||'').normalize('NFKC').trim(),id=r.url?.match(/bc_(\d+)/)?.[1];if(!id||!c.name||!c.address||rent===null||fee===null||rent<=0||rent+fee>100000||!(area>=35&&area<=60)||!['2K','2DK','2LDK'].includes(layout))continue;await env.DB.prepare('INSERT OR IGNORE INTO rental_observations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(day,'SUUMO',id,c.name,c.address,rent,fee,area,layout,c.built||null,null,c.access||null,r.url).run();saved++}
 return {http:res.status,cards:cards.length,parsed,saved,complete:false};
}

async function rentalCooldown(db,url){await db.prepare("CREATE TABLE IF NOT EXISTS rental_backoff(url TEXT PRIMARY KEY,until_ms INTEGER,status INTEGER)").run();const r=await db.prepare("SELECT * FROM rental_backoff WHERE url=? AND until_ms>?").bind(url,Date.now()).first();return r?{http:r.status,saved:0,links:[],retryAt:new Date(r.until_ms).toISOString(),reason:'source cooldown'}:null}
async function rentalBackoff(db,url,res){if(![403,429,503].includes(res.status))return;const raw=res.headers.get('Retry-After');const n=raw&&/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-Date.now():0;const delay=Math.max(res.status===403?86400000:3600000,Number.isFinite(n)?n:0);await db.prepare("INSERT OR REPLACE INTO rental_backoff VALUES (?,?,?)").bind(url,Date.now()+delay,res.status).run()}

export async function niftyRentalProbe(env,region){
 if(!regions.includes(region))throw Error('invalid region');
 const url='https://myhome.nifty.com/rent/ct_mansion/'+region+'/search/';
 const robots=await fetch('https://myhome.nifty.com/robots.txt');if(!robots.ok)return {http:robots.status,reason:'robots unavailable',saved:0};
 const text=await robots.text();
 // Diagnostic only: report rules for review before fetching listing pages.
 return {url,robots:text.slice(0,18000),saved:0,stage:'robots review required'};
}

export async function rentalHistory(env,source,id){if(!['SUUMO','NIFTY'].includes(source)||!id||id.length>128)return [];await rentalInit(env.DB);return (await env.DB.prepare("SELECT day,rent,management,rent+management AS total FROM rental_observations WHERE source=? AND listing_id=? ORDER BY day DESC LIMIT 365").bind(source,id).all()).results}
