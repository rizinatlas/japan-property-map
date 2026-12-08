import {crawlCity} from './suumo-crawl.js';
export async function saveCity(env,url){
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const known=await env.DB.prepare("SELECT identity_key FROM properties WHERE identity_key LIKE 'SUUMO:%'").all();
 const tracked=new Set(known.results.map(r=>r.identity_key.slice(6)));
 const result=await crawlCity(url,8,tracked);
 // Save valid observations even when coverage is partial; never mark market complete.
 await env.DB.prepare('INSERT OR IGNORE INTO runs(week,complete) VALUES (?,0)').bind(day).run();
 let saved=0;
 for(const r of result.candidates){
 const identity='SUUMO:'+r.id;
 const station=r.access?.match(/「([^」]+)」/)?.[1]??null;
 const batch=await env.DB.batch([
 env.DB.prepare('INSERT OR IGNORE INTO properties(identity_key,name,address,station) VALUES (?,?,?,?)').bind(identity,r.name,r.address,station),
 env.DB.prepare('INSERT OR IGNORE INTO observations(week,property_id,source,listing_id,url,price,area,layout,built,fee,raw) SELECT ?,id,?,?,?,?,?,?,?,?,? FROM properties WHERE identity_key=?').bind(day,'SUUMO',r.id,r.url,r.price,r.area,r.layout,r.built,null,JSON.stringify(r),identity)
 ]);
 saved+=batch[1].meta.changes||0;
 }
 return {...result,saved,day,marketComplete:false};
}
export async function discoverCities(region){
 if(!['tokyo','saitama','kanagawa','chiba','ibaraki','gunma','tochigi','yamanashi'].includes(region))throw Error('Invalid region');
 const response=await fetch('https://suumo.jp/ms/chuko/'+region+'/');
 if(!response.ok)throw Error('HTTP '+response.status);
 const html=await response.text(),cities=new Set();
 for(const m of html.matchAll(/href=["']([^"']+)["']/g)){
 let u;try{u=new URL(m[1],'https://suumo.jp')}catch{continue}
 if(u.origin==='https://suumo.jp'&&new RegExp('^/ms/chuko/'+region+'/sc_[a-z0-9_]+/$').test(u.pathname))cities.add(u.origin+u.pathname);
 }
 return {region,cities:[...cities],coverageVerified:false};
}
