export async function transit(env){
 const key=env.GOOGLE_GEOCODING_API_KEY;if(!key)return {error:'missing key'};
 const db=env.DB;
 await db.prepare("CREATE TABLE IF NOT EXISTS station_routes_jp(station_key TEXT PRIMARY KEY,lat REAL,lng REAL,minutes INTEGER,transfers INTEGER,updated INTEGER)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS transit_retry(property_id INTEGER PRIMARY KEY,retry_after INTEGER)").run();
 const cols=(await db.prepare("PRAGMA table_info(properties)").all()).results;
 for(const name of ['transfers','access_min','total_min'])if(!cols.some(c=>c.name===name)){try{await db.prepare('ALTER TABLE properties ADD COLUMN '+name+' INTEGER').run()}catch(e){if(!String(e).includes('duplicate column'))throw e}}
 const rows=(await db.prepare("SELECT p.id,p.address,p.station,o.raw FROM properties p JOIN observations o ON o.property_id=p.id WHERE (p.train_min IS NULL OR p.transfers IS NULL) AND NOT EXISTS (SELECT 1 FROM transit_retry t WHERE t.property_id=p.id AND t.retry_after>unixepoch()*1000) AND o.week=(SELECT MAX(week) FROM observations WHERE property_id=p.id) ORDER BY p.id LIMIT 20").all()).results;
 let saved=0;const errors=[];
 for(const r of rows){
 await db.prepare('INSERT OR REPLACE INTO transit_retry VALUES (?,?)').bind(r.id,Date.now()+86400000).run();
 let raw;try{raw=JSON.parse(r.raw)}catch{continue}
 const access=String(raw.access||raw.fields?.mh_d_traffic_text||'').normalize('NFKC');
 const m=access.match(/^(.*?)\s*[「『]([^」』]+)[」』](?:駅)?/)||access.match(/^(.*?)\s+([^\s]+)駅/)||access.match(/^()([^\s]+)駅/);
 const station=(m?.[2]||r.station||'').replace(/駅$/,'');if(!station||!r.address)continue;
 const locality=r.address.match(/^.*?[都道府県].*?[市区町村]/)?.[0];if(!locality)continue;
 const stationKey=locality+' '+(m?.[1]||'')+' '+station+'駅';
 let cached=await db.prepare("SELECT * FROM station_routes_jp WHERE station_key=? AND updated>?").bind(stationKey,Date.now()-7*86400000).first();
 if(!cached){
 try{
 const prefecture=r.address.match(/^.*?[都道府県]/)?.[0]||'';
 const normalize=s=>String(s||'').normalize('NFKC').replace(/\s/g,'').replace(/駅$/,'');
 let hit,data;
 for(const query of [stationKey,prefecture+' '+(m?.[1]||'')+' '+station+'駅',prefecture+' '+station+'駅']){
 const g=new URL('https://maps.googleapis.com/maps/api/geocode/json');g.searchParams.set('address',query);g.searchParams.set('region','jp');g.searchParams.set('language','ja');g.searchParams.set('key',key);
 data=await (await fetch(g)).json();
 hit=data.results?.find(h=>!h.partial_match&&h.types?.some(t=>['train_station','transit_station','subway_station','light_rail_station'].includes(t))&&h.address_components?.some(v=>normalize(v.long_name)===normalize(station)));
 if(hit)break;
 if(['OVER_QUERY_LIMIT','REQUEST_DENIED'].includes(data.status))break;
 }
 if(!hit){errors.push({id:r.id,status:data?.status,reason:'station not verified after regional retry',station:stationKey});continue}
 const {lat,lng}=hit.geometry.location;
 const target=new URL('https://api.transit.ls8h.com/api/v1/plan');target.searchParams.set('from','geo:'+lat+','+lng);target.searchParams.set('to','geo:35.6896,139.7006');
 const res=await fetch(target);const d=await res.json();
 if(!res.ok){errors.push({id:r.id,status:res.status});if([403,429].includes(res.status))break;continue}
 const journeys=(d.journeys||[]).filter(j=>Number.isFinite(j.durationSecs)&&j.durationSecs>0&&Number.isInteger(j.transferCount)&&j.transferCount<=2&&j.legs?.some(l=>l.kind==='transit')&&j.legs.filter(l=>l.kind==='transit').every(l=>l.mode==='rail'&&!/新幹線|shinkansen|bullet train/i.test(l.routeName||'')));
 journeys.sort((a,b)=>a.durationSecs-b.durationSecs);
 const best=journeys[0];if(!best){errors.push({id:r.id,reason:'no qualifying rail journey',station:stationKey});continue}
 const minutes=Math.ceil(best.durationSecs/60),transfers=best.transferCount;
 cached={lat,lng,minutes,transfers};await db.prepare("INSERT OR REPLACE INTO station_routes_jp VALUES (?,?,?,?,?,?)").bind(stationKey,lat,lng,minutes,transfers,Date.now()).run();
 }catch(e){errors.push({id:r.id,reason:'lookup failed'});continue}}
 const walk=access.match(/徒歩\s*(\d+)\s*分/),bus=access.match(/バス\s*(\d+)\s*分/);
 const accessMin=walk||bus?Number(walk?.[1]||0)+Number(bus?.[1]||0):null;
 await db.prepare("UPDATE properties SET station=?,station_lat=?,station_lng=?,train_min=?,transfers=?,access_min=?,total_min=? WHERE id=?").bind(station,cached.lat,cached.lng,cached.minutes,cached.transfers,accessMin,accessMin===null?null:accessMin+cached.minutes,r.id).run();saved++;
 if(saved>=3)break;
 }
 return {saved,errors,attempted:rows.length};
}
