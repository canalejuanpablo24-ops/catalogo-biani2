// Use the same live, public, read-only endpoint as the Biani storefront.
export const URL_CATALOGO='https://pedidos.biani.com.ar/api/catalog';
export function catalogRows(raw,now=Date.now()){
 const source=raw?.products;
 const age=now-Date.parse(raw?.capturedAt);
 if(raw?.stale!==false||!Number.isFinite(age)||age < -60000||age > 10*60000||!Array.isArray(source)||!source.length||source.length>20000)throw Error('Lista de Biani no verificada');
 const archived=new Set(Array.isArray(raw.archivedCodes)?raw.archivedCodes.map(String):[]);
 const seen=new Map();
 for(const p of source){const c=String(p?.code??'');seen.set(c,(seen.get(c)??0)+1);}
 const rows=[];
 for(const p of source){
  const code=String(p?.code??'');
  if(!/^\d{1,16}$/.test(code)||seen.get(code)!==1||archived.has(code)||p.hidden||p.missingFromSheet||typeof p.name!=='string'||!p.name.trim())continue;
  rows.push({code,name:p.name.trim().replace(/[\r\n]+/g,' ').slice(0,180),cents:Number.isSafeInteger(p.price)&&p.price>0&&p.price<=1e9?p.price:null,step:Number.isSafeInteger(p.min)&&p.min>0&&p.min<=10000?p.min:null,unavailable:Boolean(p.out||p.sharedUnavailable), keywords:String(p.searchCategory??'').slice(0,80)});
 }
 if(!rows.length)throw Error('Lista de Biani vacía');
 return rows;
}
export async function readCatalog(){
 const r=await fetch(URL_CATALOGO,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Lista de Biani no disponible');
 return catalogRows(await r.json());
}
