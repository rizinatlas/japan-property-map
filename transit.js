export async function transit(env){

 const db=env.DB;
 await db.prepare("CREATE TABLE IF NOT EXISTS rental_route_cache(station_id TEXT PRIMARY KEY,minutes INTEGER,transfers INTEGER,updated INTEGER)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS station_routes_id(station_key TEXT PRIMARY KEY,lat REAL,lng REAL,minutes INTEGER,transfers INTEGER,updated INTEGER)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS transit_retry_id(property_id INTEGER PRIMARY KEY,retry_after INTEGER)").run();
 const cols=(await db.prepare("PRAGMA table_info(properties)").all()).results;
 for(const name of ['transfers','access_min','total_min'])if(!cols.some(c=>c.name===name)){try{await db.prepare('ALTER TABLE properties ADD COLUMN '+name+' INTEGER').run()}catch(e){if(!String(e).includes('duplicate column'))throw e}}
 await db.prepare("CREATE TABLE IF NOT EXISTS transit_priority(property_id INTEGER PRIMARY KEY)").run();
 await db.prepare("INSERT OR IGNORE INTO transit_priority SELECT id FROM properties WHERE train_min>180 OR train_min<=0").run();
 await db.batch([db.prepare("DELETE FROM transit_retry_id WHERE property_id IN (SELECT id FROM properties WHERE train_min>180 OR train_min<=0)"),db.prepare("UPDATE properties SET train_min=NULL,transfers=NULL,total_min=NULL WHERE train_min>180 OR train_min<=0"),db.prepare("DELETE FROM station_routes_id WHERE minutes>180 OR minutes<=0")]);
 const rows=(await db.prepare("SELECT p.id,p.address,p.station,o.raw FROM properties p JOIN observations o ON o.property_id=p.id WHERE (p.train_min IS NULL OR p.transfers IS NULL) AND NOT EXISTS (SELECT 1 FROM transit_retry_id t WHERE t.property_id=p.id AND t.retry_after>unixepoch()*1000) AND o.week=(SELECT MAX(week) FROM observations WHERE property_id=p.id) ORDER BY CASE WHEN EXISTS (SELECT 1 FROM transit_priority q WHERE q.property_id=p.id) THEN 0 ELSE 1 END,p.id LIMIT 20").all()).results;
 let saved=0;const errors=[];
 for(const r of rows){
 await db.prepare('INSERT OR REPLACE INTO transit_retry_id VALUES (?,?)').bind(r.id,Date.now()+86400000).run();
 let raw;try{raw=JSON.parse(r.raw)}catch{continue}
 const access=String(raw.access||raw.fields?.mh_d_traffic_text||'').normalize('NFKC');
 const m=access.match(/^(.*?)\s*[「『]([^」』]+)[」』](?:駅)?/)||access.match(/^(.*?)\s+([^\s]+)駅/)||access.match(/^()([^\s]+)駅/);
 const station=(m?.[2]||r.station||'').replace(/駅$/,'');if(!station||!r.address)continue;
 const locality=r.address.match(/^.*?[都道府県].*?[市区町村]/)?.[0];if(!locality)continue;
 const stationKey=(m?.[1]||'')+' '+station+'駅';
 let cached=await db.prepare("SELECT * FROM station_routes_id WHERE station_key=? AND updated>? AND minutes BETWEEN 1 AND 180").bind(stationKey,Date.now()-7*86400000).first();
 if(!cached){
 try{
 const norm=s=>String(s||'').normalize('NFKC').replace(/\s/g,'').replace(/駅$/,'');
 const line=norm(m?.[1]).replace(/^JR/,'').replace(/線$/,'');
 const suggest=async name=>{const u=new URL('https://api.transit.ls8h.com/api/v1/locations/suggest');u.searchParams.set('q',name);u.searchParams.set('limit','30');const res=await fetch(u);if(!res.ok)throw Error('suggest HTTP '+res.status);return (await res.json()).stations.filter(s=>norm(s.name)===norm(name)&&s.kind!=='stop')};
 const candidates=await suggest(station);let hit;
 for(const s of candidates.slice(0,8)){const res=await fetch('https://api.transit.ls8h.com/api/v1/stations/'+encodeURIComponent(s.id));if(!res.ok)continue;const d=await res.json();if(d.routes?.some(r=>r.mode==='rail'&&line&&norm(r.name).includes(line))){hit=d;break}}
 if(!hit){errors.push({id:r.id,reason:'station or line not verified',station:stationKey});continue}
 const {lat,lon:lng}=hit;
 const shared=await db.prepare("SELECT minutes,transfers FROM rental_route_cache WHERE station_id=? AND updated>? AND minutes BETWEEN 1 AND 180 AND transfers BETWEEN 0 AND 2").bind(hit.id,Date.now()-7*86400000).first();
 if(shared){cached={lat,lng,...shared};}else{
 const destinations=await suggest('新宿');const dest=destinations.find(s=>/JR|jreast/i.test(s.feedName+' '+s.feedId)&&Math.abs(s.lat-35.69)<.02&&Math.abs(s.lon-139.70)<.02);
 if(!dest){errors.push({id:r.id,reason:'Shinjuku ID not verified'});continue}
 const target=new URL('https://api.transit.ls8h.com/api/v1/plan');target.searchParams.set('from',hit.id);target.searchParams.set('to',dest.id);target.searchParams.set('time','08:00');target.searchParams.set('allowModes','rail');target.searchParams.set('maxTransfers','2');target.searchParams.set('numItineraries','6');
 const res=await fetch(target);const d=await res.json();
 if(!res.ok){errors.push({id:r.id,status:res.status});if([403,429].includes(res.status))break;continue}
 const journeys=(d.journeys||[]).filter(j=>Number.isFinite(j.durationSecs)&&j.durationSecs>0&&j.durationSecs<=10800&&Number.isInteger(j.transferCount)&&j.transferCount<=2&&j.legs?.some(l=>l.kind==='transit')&&j.legs.filter(l=>l.kind==='transit').every(l=>l.mode==='rail'&&!/新幹線|shinkansen|bullet train/i.test(l.routeName||'')));
 journeys.sort((a,b)=>a.durationSecs-b.durationSecs);
 const best=journeys[0];if(!best){errors.push({id:r.id,reason:'no qualifying rail journey',station:stationKey});continue}
 const minutes=Math.ceil(best.durationSecs/60),transfers=best.transferCount;
 await db.prepare("INSERT OR REPLACE INTO rental_route_cache VALUES (?,?,?,?)").bind(hit.id,minutes,transfers,Date.now()).run();
 cached={lat,lng,minutes,transfers};await db.prepare("INSERT OR REPLACE INTO station_routes_id VALUES (?,?,?,?,?,?)").bind(stationKey,lat,lng,minutes,transfers,Date.now()).run();}
 }catch(e){errors.push({id:r.id,reason:'lookup failed'});continue}}
 const walk=access.match(/(?:徒歩|歩)\s*(\d+)\s*分/),bus=access.match(/バス\s*(\d+)\s*分/);
 const accessMin=walk||bus?Number(walk?.[1]||0)+Number(bus?.[1]||0):null;
 await db.prepare("UPDATE properties SET station=?,station_lat=?,station_lng=?,train_min=?,transfers=?,access_min=?,total_min=? WHERE id=?").bind(station,cached.lat,cached.lng,cached.minutes,cached.transfers,accessMin,accessMin===null?null:accessMin+cached.minutes,r.id).run();await db.prepare('DELETE FROM transit_priority WHERE property_id=?').bind(r.id).run();saved++;
 if(saved>=3)break;
 }
 return {saved,errors,attempted:rows.length};
}
