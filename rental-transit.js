export async function rentalEnrich(env,manual=false){
 const db=env.DB;
 await db.prepare("CREATE TABLE IF NOT EXISTS rental_metadata(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT,listing_id TEXT,station TEXT,train_min INTEGER,access_min INTEGER,transfers INTEGER,total_min INTEGER,retry_after INTEGER DEFAULT 0,UNIQUE(source,listing_id))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS rental_station_positions(source TEXT,listing_id TEXT,lat REAL,lng REAL,PRIMARY KEY(source,listing_id))").run();
 await db.prepare("INSERT OR IGNORE INTO rental_metadata(source,listing_id) SELECT DISTINCT source,listing_id FROM rental_observations").run();
 const rows=(await db.prepare("SELECT m.id,m.source,m.listing_id,o.access FROM rental_metadata m JOIN rental_observations o ON o.source=m.source AND o.listing_id=m.listing_id WHERE m.train_min IS NULL AND (m.retry_after<=? OR ?=1) AND o.day=(SELECT MAX(day) FROM rental_observations WHERE source=m.source AND listing_id=m.listing_id) ORDER BY m.retry_after,m.id LIMIT 3").bind(Date.now(),manual?1:0).all()).results;
 await db.prepare("CREATE TABLE IF NOT EXISTS rental_route_cache(station_id TEXT PRIMARY KEY,minutes INTEGER,transfers INTEGER,updated INTEGER)").run();
 let saved=0,cacheHits=0;const errors=[];
 for(const r of rows){
 await db.prepare("UPDATE rental_metadata SET retry_after=? WHERE id=?").bind(Date.now()+86400000,r.id).run();
 const access=String(r.access||'').normalize('NFKC');
 const first=access.split(/\s+(?=[^\s/]+線\/)/)[0];
 const busFirst=first.match(/バス\s*(\d+)分/);
 if(busFirst&&Number(busFirst[1])>20){errors.push({id:r.id,reason:'first listed bus access exceeds 20 minutes; other routes unverified'});continue;}
 if(/車\s*\d+分/.test(first)&&!/(?:徒歩|歩|バス)\s*\d+分/.test(access)){errors.push({id:r.id,reason:'car-only listed access; excluded from commute calculation'});continue;}
 const m=access.match(/^(.+?)\/(.+?)駅?\s*(?:徒歩|歩)\s*(\d+)分/)||access.match(/^(.+?)\s*[「『]([^」』]+)[」』]\s*(?:徒歩|歩)\s*(\d+)分/);
 const n=access.match(/^([^\s]+)駅\s*(?:徒歩|歩)\s*(\d+)分\s*\(\s*([^()]+)\s*\)/);
 const b=access.match(/^([^\s]+)駅\s*バス\s*(\d+)分\s*(?:徒歩|歩)\s*(\d+)分\s*\(\s*([^()]+)\s*\)/);
 const station=(m?.[2]||n?.[1]||b?.[1]||'').replace(/駅$/,'');const line=(m?.[1]||n?.[3]||b?.[4]||'').replace(/\s*(?:など|等)\s*$/,'').trim();const walk=(b?Number(b[2])+Number(b[3]):Number(m?.[3]||n?.[2]));if(!station||!line||!Number.isFinite(walk)){errors.push({id:r.id,reason:'access parse failed',access});continue;}
 const norm=s=>String(s||'').normalize('NFKC').replace(/\s/g,'').replace(/駅$/,'');
 try{
 const suggest=async name=>{const u=new URL('https://api.transit.ls8h.com/api/v1/locations/suggest');u.searchParams.set('q',name);u.searchParams.set('limit','30');const res=await fetch(u);if(!res.ok)throw Error('suggest HTTP '+res.status);return (await res.json()).stations.filter(s=>norm(s.name)===norm(name)&&s.kind!=='stop')};
 let candidates=await suggest(station);if(!candidates.length)candidates=await suggest(station+'駅');let hit;const ln=norm(line).replace(/^JR/,'').replace(/線$/,'');const aliases=['東北','東北本','宇都宮'].includes(ln)?['東北本','宇都宮','東北線']:ln==='つくばEX'?['つくばエクスプレス','つくばEX']:['東武東上','東上'].includes(ln)?['東武東上','東上線']:['京王井の頭','井の頭'].includes(ln)?['井の頭']:[ln];
 for(const s of candidates.slice(0,5)){const res=await fetch('https://api.transit.ls8h.com/api/v1/stations/'+encodeURIComponent(s.id));if(!res.ok)continue;const d=await res.json();if(d.routes?.some(r=>r.mode==='rail'&&ln&&aliases.some(a=>norm(r.name).includes(a)))){hit=d;break}}
 if(!hit){errors.push({id:r.id,reason:'station or line not verified',station,line,candidates:candidates.map(s=>s.name)});continue;}
 await db.prepare('UPDATE rental_metadata SET station=?,access_min=? WHERE id=?').bind(station,walk,r.id).run();
 if(Number.isFinite(hit.lat)&&Number.isFinite(hit.lon))await db.prepare("INSERT OR REPLACE INTO rental_station_positions VALUES (?,?,?,?)").bind(r.source,r.listing_id,hit.lat,hit.lon).run();
 const cached=await db.prepare("SELECT minutes,transfers FROM rental_route_cache WHERE station_id=? AND updated>? AND minutes BETWEEN 1 AND 180 AND transfers BETWEEN 0 AND 2").bind(hit.id,Date.now()-7*86400000).first();
 if(cached){await db.prepare("UPDATE rental_metadata SET station=?,train_min=?,access_min=?,transfers=?,total_min=? WHERE id=?").bind(station,cached.minutes,walk,cached.transfers,walk+cached.minutes,r.id).run();saved++;cacheHits++;continue;}
 const destinations=await suggest('新宿');const dest=destinations.find(s=>/JR|jreast/i.test(s.feedName+' '+s.feedId)&&Math.abs(s.lat-35.69)<.02&&Math.abs(s.lon-139.70)<.02);if(!dest){errors.push({id:r.id,reason:'Shinjuku not found'});continue;}
 const target=new URL('https://api.transit.ls8h.com/api/v1/plan');for(const [k,v] of Object.entries({from:hit.id,to:dest.id,time:'08:00',allowModes:'rail',maxTransfers:'2',numItineraries:'6'}))target.searchParams.set(k,v);
 const res=await fetch(target);if(!res.ok){errors.push({id:r.id,reason:'route HTTP '+res.status});if([403,429].includes(res.status))break;continue}const d=await res.json();
 const journeys=(d.journeys||[]).filter(j=>Number.isFinite(j.durationSecs)&&j.durationSecs>0&&j.durationSecs<=10800&&Number.isInteger(j.transferCount)&&j.transferCount<=2&&j.legs?.some(l=>l.kind==='transit')&&j.legs.filter(l=>l.kind==='transit').every(l=>l.mode==='rail'&&!/新幹線|shinkansen|bullet train/i.test(l.routeName||''))).sort((a,b)=>a.durationSecs-b.durationSecs);
 if(!journeys.length){errors.push({id:r.id,reason:(d.journeys||[]).length&&(d.journeys||[]).every(j=>j.durationSecs>10800)?'abnormal or excessively long duration; unverified':'no qualifying journey',station,line,returned:(d.journeys||[]).length,journeys:(d.journeys||[]).map(j=>({minutes:Math.ceil(j.durationSecs/60),transfers:j.transferCount,modes:j.legs?.filter(l=>l.kind==='transit').map(l=>({mode:l.mode,route:l.routeName}))}))});continue;}const minutes=Math.ceil(journeys[0].durationSecs/60);
 await db.prepare('INSERT OR REPLACE INTO rental_route_cache VALUES (?,?,?,?)').bind(hit.id,minutes,journeys[0].transferCount,Date.now()).run();
 await db.prepare("UPDATE rental_metadata SET station=?,train_min=?,access_min=?,transfers=?,total_min=? WHERE id=?").bind(station,minutes,walk,journeys[0].transferCount,walk+minutes,r.id).run();saved++;
 }catch(e){errors.push({id:r.id,reason:String(e)});if(/HTTP (403|429)/.test(String(e)))break}
 }
 return {saved,cacheHits,attempted:rows.length,errors}
}
