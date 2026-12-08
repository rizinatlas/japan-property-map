// Authorized normalized feed ingestion. No direct portal scraping or bypass.
export async function collect(env){
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const results=[];
 for(const source of ['SUUMO','HOMES']){
  const url=env[source+'_FEED_URL'];
  if(!url){results.push({source,ok:false,reason:'feed not configured'});continue}
  try{
   const response=await fetch(url,{headers:{Accept:'application/json'}});
   if(!response.ok)throw Error('HTTP '+response.status);
   const data=await response.json();
   if(data.complete!==true||!Array.isArray(data.listings))throw Error('incomplete feed');
   const seen=new Set();
   for(const r of data.listings){
    if(typeof r.id!=='string'||!r.id||seen.has(r.id)||typeof r.name!=='string'||!Number.isSafeInteger(r.price)||r.price<=0||!Number.isFinite(r.area)||typeof r.layout!=='string'||new URL(r.url).protocol!=='https:')throw Error('invalid listing');
    seen.add(r.id);
   }
   await env.DB.prepare('INSERT OR IGNORE INTO runs(week,complete) VALUES (?,0)').bind(day).run();
   for(const r of data.listings){
    const identity=source+':'+r.id;
    await env.DB.batch([
     env.DB.prepare('INSERT OR IGNORE INTO properties(identity_key,name,address,lat,lng,station,station_lat,station_lng,train_min) VALUES (?,?,?,?,?,?,?,?,?)').bind(identity,r.name,r.address??null,r.lat??null,r.lng??null,r.station??null,r.station_lat??null,r.station_lng??null,r.train_min??null),
     env.DB.prepare('INSERT OR IGNORE INTO observations(week,property_id,source,listing_id,url,price,area,layout,built,fee,raw) SELECT ?,id,?,?,?,?,?,?,?,?,? FROM properties WHERE identity_key=?').bind(day,source,r.id,r.url,r.price,r.area,r.layout,r.built??null,r.fee??null,JSON.stringify(r),identity)
    ]);
   }
   results.push({source,ok:true,count:data.listings.length});
  }catch(e){results.push({source,ok:false,reason:String(e)})}
 }
 if(results.every(r=>r.ok))await env.DB.prepare('UPDATE runs SET complete=1 WHERE week=?').bind(day).run();
 return {day,results,complete:results.every(r=>r.ok)};
}
