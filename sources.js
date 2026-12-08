// Candidate discovery URLs; pagination and HTML extraction are not yet implemented.
export const regions=['tokyo','saitama','kanagawa','chiba','ibaraki','gunma','tochigi','yamanashi'];
export const sources={
 SUUMO:regions.map(r=>({region:r,url:'https://suumo.jp/ms/chuko/'+r+'/'})),
 HOMES:regions.map(r=>({region:r,url:'https://www.homes.co.jp/mansion/chuko/theme/11114/'+r+'/list/'}))
};
export function candidate(r,maxPrice=10000000){
 return Number.isFinite(r.price)&&r.price>0&&r.price<=maxPrice&&Number.isFinite(r.area)&&r.area>=35&&r.area<=60&&['2K','2DK','2LDK'].includes(r.layout);
}
export function verified(r){
 return candidate(r)&&r.seismicVerified===true&&['RC','SRC'].includes(r.structure)&&Number.isFinite(r.totalMin)&&r.totalMin<=90&&Number.isInteger(r.transfers)&&r.transfers<=2&&Number.isFinite(r.accessMin)&&r.accessMin<=20&&r.shinkansen===false;
}
