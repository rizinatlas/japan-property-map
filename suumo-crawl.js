import {parseSuumo} from './suumo-parser.js';
import {candidate} from './sources.js';
export async function crawlCity(start,maxPages=8,tracked=new Set()){
 const base=new URL(start);
 if(base.origin!=='https://suumo.jp'||!/^\/ms\/chuko\/(tokyo|saitama|kanagawa|chiba|ibaraki|gunma|tochigi|yamanashi)\/sc_[a-z0-9_]+\/$/.test(base.pathname))throw Error('Invalid city URL');
 const pending=[base.href],visited=new Set(),rows=new Map(),errors=[];
 while(pending.length&&visited.size<maxPages){
  const url=pending.shift();if(visited.has(url))continue;visited.add(url);
  try{
   const response=await fetch(url,{redirect:'follow'});
   if(new URL(response.url).pathname!==base.pathname)throw Error('Unexpected redirect');
   const html=await response.clone().text();
   const parsed=await parseSuumo(response);
   for(const r of parsed){
    const id=r.url?.match(/nc_(\d+)/)?.[1];
    if(!id||!r.name||r.price==null||r.area==null||!r.layout||!r.address||!r.built){errors.push('Incomplete listing on '+url);continue}
    rows.set(id,{...r,id});
   }
   for(const m of html.matchAll(/href=["']([^"']+)["']/g)){
    let u;try{u=new URL(m[1].replace(/&amp;/g,'&'),base)}catch{continue}
    if(u.origin===base.origin&&u.pathname===base.pathname&&/^\d+$/.test(u.searchParams.get('page')||'')){
     const next=new URL(base);next.searchParams.set('page',u.searchParams.get('page'));
     if(!visited.has(next.href)&&!pending.includes(next.href))pending.push(next.href);
    }
   }
  }catch(e){errors.push(url+': '+String(e));break}
  if(pending.length)await new Promise(r=>setTimeout(r,1000));
 }
 return {pages:visited.size,pending:pending.length,parsed:rows.size,candidates:[...rows.values()].filter(r=>candidate(r,10000000)||tracked.has(r.id)),errors,complete:pending.length===0&&errors.length===0};
}
