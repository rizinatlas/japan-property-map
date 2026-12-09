import {rentalList} from './rental.js';
export async function rentalGeo(env){
 if(!env.GOOGLE_GEOCODING_API_KEY)return {error:'Missing geocoding key'};
 await rentalList(env);const db=env.DB;
 await db.prepare("CREATE TABLE IF NOT EXISTS rental_geo_retry(source TEXT,listing_id TEXT,retry_after INTEGER,PRIMARY KEY(source,listing_id))").run();
 await db.prepare("DELETE FROM rental_coordinates WHERE updated<?").bind(Date.now()-2592000000).run();
 const rows=(await db.prepare("SELECT o.source,o.listing_id,o.address FROM rental_observations o WHERE o.day=(SELECT MAX(day) FROM rental_observations WHERE source=o.source) AND o.address<>'' AND NOT EXISTS(SELECT 1 FROM rental_coordinates g WHERE g.source=o.source AND g.listing_id=o.listing_id) AND NOT EXISTS(SELECT 1 FROM rental_geo_retry t WHERE t.source=o.source AND t.listing_id=o.listing_id AND t.retry_after>?) LIMIT 5").bind(Date.now()).all()).results;
 let saved=0;const errors=[];
 for(const r of rows){
 await db.prepare("INSERT OR REPLACE INTO rental_geo_retry VALUES (?,?,?)").bind(r.source,r.listing_id,Date.now()+86400000).run();
 const u=new URL('https://maps.googleapis.com/maps/api/geocode/json');for(const [k,v] of Object.entries({address:r.address,region:'jp',language:'ja',key:env.GOOGLE_GEOCODING_API_KEY}))u.searchParams.set(k,v);
 try{const d=await (await fetch(u)).json();const h=d.results?.[0];if(d.status!=='OK'||!h||h.partial_match){errors.push({id:r.listing_id,status:d.status});if(['REQUEST_DENIED','OVER_QUERY_LIMIT'].includes(d.status))break;continue}
 const {lat,lng}=h.geometry.location;await db.prepare("INSERT OR REPLACE INTO rental_coordinates VALUES (?,?,?,?,?,?)").bind(r.source,r.listing_id,lat,lng,h.geometry.location_type,Date.now()).run();saved++;
 }catch{errors.push({id:r.listing_id,status:'fetch failed'})}
 }return {saved,attempted:rows.length,errors}
}
