export async function rentalInit(db){await db.prepare("CREATE TABLE IF NOT EXISTS rental_observations(day TEXT,source TEXT,listing_id TEXT,name TEXT,address TEXT,rent INTEGER,management INTEGER,area REAL,layout TEXT,built TEXT,structure TEXT,access TEXT,url TEXT,PRIMARY KEY(day,source,listing_id))").run()}
export async function rentalList(env){await rentalInit(env.DB);return (await env.DB.prepare("SELECT * FROM rental_observations WHERE day=(SELECT MAX(day) FROM rental_observations) AND rent+management<=100000 ORDER BY rent+management").all()).results}

const regions=['tokyo','saitama','kanagawa','chiba','ibaraki','gunma','tochigi','yamanashi'];
export async function rentalProbe(env,region){
 if(!regions.includes(region))throw Error('invalid region');
 const url='https://suumo.jp/chintai/'+region+'/';
 const res=await fetch(url);if(!res.ok)return {http:res.status,links:[],saved:0};
 const html=await res.text();const links=new Set();
 for(const m of html.matchAll(/href=["']([^"']+)["']/g)){try{const u=new URL(m[1],url);if(u.origin==='https://suumo.jp'&&new RegExp('^/chintai/'+region+'/sc_[a-z0-9_]+/$').test(u.pathname)&&!u.search)links.add(u.href)}catch{}}
 return {http:res.status,links:[...links],saved:0};
}
export function rentalYen(v){const s=String(v||'').normalize('NFKC').replace(/[,\s]/g,'');if(s==='なし'||s==='0円')return 0;const m=s.match(/^(\d+(?:\.\d+)?)(万円|円)$/);return m?Math.round(Number(m[1])*(m[2]==='万円'?10000:1)):null}
export async function rentalCity(env,url){
 const u=new URL(url);if(u.origin!=='https://suumo.jp'||!/^\/chintai\/(tokyo|saitama|kanagawa|chiba|ibaraki|gunma|tochigi|yamanashi)\/sc_[a-z0-9_]+\/$/.test(u.pathname)||u.search)throw Error('invalid city');
 const res=await fetch(u);if(!res.ok)return {http:res.status,saved:0};
 const cards=[];let card=null,room=null;const capture=(selector,key,isRoom=false)=>({element(e){const obj=isRoom?room:card;if(!obj)return;obj[key]='';e.onEndTag(()=>obj[key]=String(obj[key]||'').trim());},text(t){const obj=isRoom?room:card;if(obj)obj[key]=(obj[key]||'')+t.text}});
 const rw=new HTMLRewriter().on('.cassetteitem',{element(e){card={rooms:[]};cards.push(card);e.onEndTag(()=>card=null)}}).on('.cassetteitem_content-title',capture('', 'name')).on('.cassetteitem_detail-col1',capture('','address')).on('.cassetteitem_detail-col2',capture('','access')).on('.cassetteitem_detail-col3',capture('','built')).on('.cassetteitem_other tbody tr',{element(e){if(!card)return;room={};card.rooms.push(room);e.onEndTag(()=>room=null)}}).on('.cassetteitem_price--rent',capture('','rent',true)).on('.cassetteitem_price--administration',capture('','management',true)).on('.cassetteitem_madori',capture('','layout',true)).on('.cassetteitem_menseki',capture('','area',true)).on('.cassetteitem_other a[href]',{element(e){if(room){const h=e.getAttribute('href');if(/\/chintai\/bc_\d+\//.test(h))room.url=new URL(h,u).href}}});
 await rw.transform(res).text();await rentalInit(env.DB);let saved=0,parsed=0;const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 for(const c of cards)for(const r of c.rooms){parsed++;const rent=rentalYen(r.rent),fee=rentalYen(r.management),area=Number(String(r.area||'').normalize('NFKC').match(/[\d.]+/)?.[0]),layout=String(r.layout||'').normalize('NFKC').trim(),id=r.url?.match(/bc_(\d+)/)?.[1];if(!id||!c.name||!c.address||rent===null||fee===null||rent<=0||rent+fee>100000||!(area>=35&&area<=60)||!['2K','2DK','2LDK'].includes(layout))continue;await env.DB.prepare('INSERT OR IGNORE INTO rental_observations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(day,'SUUMO',id,c.name,c.address,rent,fee,area,layout,c.built||null,null,c.access||null,r.url).run();saved++}
 return {http:res.status,cards:cards.length,parsed,saved,complete:false};
}
