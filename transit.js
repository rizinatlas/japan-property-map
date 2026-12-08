export async function transit(env){
 const key=env.GOOGLE_GEOCODING_API_KEY;if(!key)return {error:'missing key'};
 const db=env.DB;
 await db.prepare("CREATE TABLE IF NOT EXISTS station_routes(station_key TEXT PRIMARY KEY,lat REAL,lng REAL,minutes INTEGER,transfers INTEGER,updated INTEGER)").run();
 const rows=(await db.prepare("SELECT p.id,p.address,p.station,o.raw FROM properties p JOIN observations o ON o.property_id=p.id WHERE p.train_min IS NULL AND o.week=(SELECT MAX(week) FROM observations WHERE property_id=p.id) ORDER BY p.id LIMIT 20").all()).results;
 let saved=0;const errors=[];
 for(const r of rows){
 let raw;try{raw=JSON.parse(r.raw)}catch{continue}
 const access=String(raw.access||raw.fields?.mh_d_traffic_text||'').normalize('NFKC');
 const m=access.match(/^(.*?)\s*[「『]?([^「『」』\s]+)[」』]?駅/);
 const station=m?.[2]||r.station;if(!station||!r.address)continue;
 const locality=r.address.match(/^.*?[都道府県].*?[市区町村]/)?.[0];if(!locality)continue;
 const stationKey=locality+' '+(m?.[1]||'')+' '+station+'駅';
 let cached=await db.prepare("SELECT * FROM station_routes WHERE station_key=? AND updated>?").bind(stationKey,Date.now()-7*86400000).first();
 if(!cached){
 try{
 const g=new URL('https://maps.googleapis.com/maps/api/geocode/json');g.searchParams.set('address',stationKey);g.searchParams.set('region','jp');g.searchParams.set('key',key);
 const data=await (await fetch(g)).json();const hit=data.results?.[0];if(data.status!=='OK'||!hit||hit.partial_match||!hit.types?.some(t=>['train_station','transit_station','subway_station','light_rail_station'].includes(t))){errors.push({id:r.id,status:data.status,reason:'station not verified',station:stationKey,types:hit?.types});continue}
 const {lat,lng}=hit.geometry.location;
 const dep=new Date(Date.now()+9*3600000);dep.setUTCDate(dep.getUTCDate()+1);dep.setUTCHours(8,0,0,0);const departureTime=new Date(dep.getTime()-9*3600000).toISOString();
 const res=await fetch('https://routes.googleapis.com/directions/v2:computeRoutes',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'routes.duration,routes.legs.steps.travelMode,routes.legs.steps.transitDetails.transitLine.vehicle.type,routes.legs.steps.transitDetails.transitLine.name'},body:JSON.stringify({origin:{address:stationKey+' 日本'},destination:{location:{latLng:{latitude:35.6896,longitude:139.7006}}},travelMode:'TRANSIT',departureTime})});
 const d=await res.json();const route=d.routes?.[0];if(!res.ok||!route){errors.push({id:r.id,status:res.status,reason:d.error?.status||'no route',station:stationKey,departureTime,responseKeys:Object.keys(d)});if(res.status===403||res.status===429)break;continue}
 const steps=route.legs.flatMap(l=>l.steps||[]).filter(s=>s.travelMode==='TRANSIT');if(!steps.length||steps.some(s=>/新幹線|shinkansen|bullet train/i.test(s.transitDetails?.transitLine?.name||'')||['HIGH_SPEED_TRAIN','BUS','INTERCITY_BUS','TROLLEYBUS'].includes(s.transitDetails?.transitLine?.vehicle?.type)))continue;
 const minutes=Math.ceil(Number(route.duration.replace('s',''))/60),transfers=steps.length-1;if(!Number.isFinite(minutes))continue;
 cached={lat,lng,minutes,transfers};await db.prepare("INSERT OR REPLACE INTO station_routes VALUES (?,?,?,?,?,?)").bind(stationKey,lat,lng,minutes,transfers,Date.now()).run();
 }catch(e){errors.push({id:r.id,reason:'lookup failed'});continue}}
 await db.prepare("UPDATE properties SET station=?,station_lat=?,station_lng=?,train_min=? WHERE id=?").bind(station,cached.lat,cached.lng,cached.minutes,r.id).run();saved++;
 if(saved>=3)break;
 }
 return {saved,errors,attempted:rows.length};
}
