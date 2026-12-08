export async function importNifty(req,env){
 if(req.method!=='POST')return new Response('POST required',{status:405});
 if(!env.COLLECTOR_TEST_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.COLLECTOR_TEST_TOKEN)return Response.json({error:'unauthorized'},{status:401});
 let rows;try{rows=await req.json()}catch{return Response.json({error:'invalid JSON'},{status:400})}
 if(!Array.isArray(rows)||rows.length>20)return Response.json({error:'expected array of at most 20 rows'},{status:400});
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 await env.DB.prepare('INSERT OR IGNORE INTO runs(week,complete) VALUES (?,0)').bind(day).run();
 let saved=0,skipped=0;const norm=x=>String(x??'').normalize('NFKC');
 for(const r of rows){
 const f=r?.fields??{},source={homes:'HOMES',athome:'ATHOME'}[r?.source],id=r?.source_ids?.length===1?r.source_ids[0]:null;
 const price=f.mh_d_price_value,area=Number(norm(f.mh_d_exclusive_area).match(/^\d+(?:\.\d+)?/)?.[0]),layout=norm(f.mh_d_room_layout),built=norm(f.mh_d_building_date_and_age),structure=norm(f.mh_d_building_construction),address=norm(f.mh_d_address);
 const name=norm(r?.title?.[0]).split('の中古マンションの詳細情報')[0];
 if(!source||typeof id!=='string'||!/^[\w-]{1,100}$/.test(id)||!/^https:\/\/myhome\.nifty\.com\/chuko-mansion\/[a-z0-9_]+\/[a-z0-9_]+\/detail_[a-f0-9]+\/$/.test(r.url)||!Number.isInteger(price)||price<=0||price>10000000||!(area>=35&&area<=60)||!['2K','2DK','2LDK'].includes(layout)||! /^(?:SRC|RC)(?:$|\()/.test(structure)||!address||!name){skipped++;continue}
 const date=built.match(/^(\d{4})年(\d{1,2})月/);if(!date||Number(date[1])*12+Number(date[2])<1981*12+6){skipped++;continue}
 const identity=source+':'+id;
 const batch=await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO properties(identity_key,name,address) VALUES (?,?,?)').bind(identity,name,address),env.DB.prepare('INSERT OR IGNORE INTO observations(week,property_id,source,listing_id,url,price,area,layout,built,fee,raw) SELECT ?,id,?,?,?,?,?,?,?,?,? FROM properties WHERE identity_key=?').bind(day,source,id,r.url,price,area,layout,built,null,JSON.stringify(r),identity)]);
 saved+=batch[1].meta.changes||0;
 }
 return Response.json({saved,skipped,received:rows.length,day,marketComplete:false});
}
