export async function geo(req,env){
 if(req.method!=='POST')return new Response('POST required',{status:405});
 if(!env.COLLECTOR_TEST_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.COLLECTOR_TEST_TOKEN)return Response.json({error:'unauthorized'},{status:401});
 return geoBatch(env);
}
export async function geoBatch(env){
 if(!env.GOOGLE_GEOCODING_API_KEY)return Response.json({error:'Missing GOOGLE_GEOCODING_API_KEY'},{status:503});
 const cols=(await env.DB.prepare("PRAGMA table_info(properties)").all()).results;
 if(!cols.some(c=>c.name==='geo_precision')){try{await env.DB.prepare("ALTER TABLE properties ADD COLUMN geo_precision TEXT").run()}catch(e){if(!String(e).includes('duplicate column'))throw e}}
 const rows=(await env.DB.prepare("SELECT id,address FROM properties WHERE (lat IS NULL OR lng IS NULL) AND address IS NOT NULL AND address<>'' ORDER BY id LIMIT 10").all()).results;
 let saved=0;const errors=[];
 for(const row of rows){
 const url=new URL('https://maps.googleapis.com/maps/api/geocode/json');url.searchParams.set('address',row.address);url.searchParams.set('region','jp');url.searchParams.set('language','ja');url.searchParams.set('key',env.GOOGLE_GEOCODING_API_KEY);
 try{const res=await fetch(url);const data=await res.json();const hit=data.results?.[0];if(data.status!=='OK'||!hit||hit.partial_match||!['ROOFTOP','RANGE_INTERPOLATED','GEOMETRIC_CENTER','APPROXIMATE'].includes(hit.geometry?.location_type)){errors.push({id:row.id,status:data.status,precision:hit?.geometry?.location_type});if(['REQUEST_DENIED','OVER_QUERY_LIMIT'].includes(data.status))break;continue}
 const {lat,lng}=hit.geometry.location;await env.DB.prepare('UPDATE properties SET lat=?,lng=?,geo_precision=? WHERE id=?').bind(lat,lng,hit.geometry.location_type,row.id).run();saved++;
 }catch(e){errors.push({id:row.id,status:'fetch error'})}
 }
 return Response.json({attempted:rows.length,saved,errors});
}
