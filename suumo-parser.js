// Experimental parser; validate against current live HTML before production use.
export async function parseSuumo(response){
 if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))throw Error('Invalid HTML response');
 const cards=[];let card=null,key='',value='';
 const clean=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim();
 const rw=new HTMLRewriter()
 .on('.property_unit',{element(e){card={fields:{},links:[]};cards.push(card);e.onEndTag(()=>{card=null;key='';value=''})}})
 .on('.property_unit .dottable-line dt',{element(e){key='';},text(t){key+=t.text}})
 .on('.property_unit .dottable-line dd',{element(e){value='';const c=card,k=clean(key);e.onEndTag(()=>{if(c&&k)c.fields[k]=clean(value)})},text(t){value+=t.text}})
 .on('.property_unit a[href]',{element(e){if(card)card.links.push(e.getAttribute('href'))}});
 await rw.transform(response).text();
 if(!cards.length)throw Error('No recognized property cards; not a verified empty result');
 return cards.map(c=>{const f=c.fields;const p=(f['販売価格']||'').replace(/,/g,'');const a=(f['専有面積']||'').match(/([\d.]+)\s*(?:m2|㎡|m²)/);const m=p.match(/^([\d.]+)万円$/);const link=c.links.find(x=>/nc_\d+/.test(x));return {name:f['物件名']||null,price:m?Number(m[1])*10000:null,area:a?Number(a[1]):null,layout:f['間取り']||null,address:f['所在地']||null,built:f['築年月']||null,access:f['沿線・駅']||null,url:link?new URL(link,'https://suumo.jp').href:null,fields:f}});
}
