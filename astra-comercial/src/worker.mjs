import {interact,localIntent,money,snapshot} from './core.mjs';
import {readCatalog} from './catalog.mjs';
import {interpret,reply,transcribe} from './providers.mjs';

const enc=new TextEncoder();
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};
const plain=(s,status=200,headers={})=>new Response(s,{status,headers:{...noStore,...headers,'Content-Type':'text/plain; charset=utf-8'}});
const eq=(a,b)=>{const x=enc.encode(a),y=enc.encode(b);let d=x.length^y.length;for(let i=0;i<y.length;i++)d|=(x[i]??0)^y[i];return !d;};
export async function sign(secret,bytes){
 const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return 'sha256='+Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}
const root=e=>e.ASTRA_STATE.get(e.ASTRA_STATE.idFromName('pilot-v1'));
const has=(s,p)=>String(s??'').split(',').map(x=>x.trim()).includes(p);
const tel=s=>/^\d{8,18}$/.test(s??'');
export function accept(body,e,now=Date.now()){
 const events=[];
 if(body?.object!=='whatsapp_business_account'||!e.META_WABA_ID||!e.META_PHONE_ID)return events;
 for(const x of (body.entry??[])){
  if(String(x.id)!==e.META_WABA_ID)continue;
  for(const c of (x.changes??[])){
   if(c.field!=='messages'||c.value?.metadata?.phone_number_id!==e.META_PHONE_ID)continue;
   for(const m of (c.value.messages??[])){
    if(!tel(m.from)||has(e.BLOCKED_NUMBERS,m.from)||!has(e.PILOT_NUMBERS,m.from)||m.group_id||m.context?.group_id||!/^[A-Za-z0-9_.=+\/-]{1,220}$/.test(m.id??''))continue;
    const ts=Number(m.timestamp)*1000;
    if(!Number.isFinite(ts)||ts>now+120000||now-ts>3600000)continue;
    if(m.type==='text'&&typeof m.text?.body==='string')events.push({id:m.id,to:m.from,ts,text:m.text.body.slice(0,1500)});
    if(m.type==='audio'&&/^\d{5,40}$/.test(m.audio?.id??''))events.push({id:m.id,to:m.from,ts,audio:m.audio.id});
    if(events.length>50)throw Error('Lote excedido');
   }
  }
 }
 return events;
}
async function limitedBody(req,max){
 const parts=[];let size=0;const reader=req.body?.getReader();
 if(!reader)return new Uint8Array();
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('Límite');}parts.push(value);}}finally{reader.releaseLock();}
 const out=new Uint8Array(size);let off=0;for(const p of parts){out.set(p,off);off+=p.length;}return out;
}
export default {async fetch(req,e){
 const u=new URL(req.url), path=u.pathname;
 if(path==='/health'&&req.method==='GET')return plain('ASTRA Comercial');
 if(path==='/webhook'){
  if(req.method==='GET'){
   if(e.META_APP_SECRET?.length>=16&&e.META_VERIFY_TOKEN?.length>=24&&u.searchParams.get('hub.mode')==='subscribe'&&eq(u.searchParams.get('hub.verify_token')??'',e.META_VERIFY_TOKEN)&&/^\d{1,40}$/.test(u.searchParams.get('hub.challenge')??''))return plain(u.searchParams.get('hub.challenge'));
   return plain('No autorizado',403);
  }
  if(req.method!=='POST')return plain('Método no permitido',405);
  if(!e.META_APP_SECRET||e.ENABLE_WEBHOOK!=='yes')return plain('Piloto desactivado',503);
  const sig=req.headers.get('x-hub-signature-256')??'';
  if(!/^sha256=[a-f0-9]{64}$/.test(sig))return plain('No autorizado',403);
  let bytes;try{bytes=await limitedBody(req,130000);}catch{return plain('Lote demasiado grande',413);}
  if(!eq(sig,await sign(e.META_APP_SECRET,bytes)))return plain('No autorizado',403);
  let events;try{events=accept(JSON.parse(new TextDecoder().decode(bytes)),e);}catch{return plain('Evento inválido',400);}
  if(!events.length)return plain('OK');
  try{
   const res=await root(e).fetch('https://state.internal/queue',{method:'POST',body:JSON.stringify(events)});
   return res.ok?plain('OK'):plain('Reintentar',503);
  }catch{return plain('Reintentar',503);}
 }
 if(path==='/panel'||/^\/panel\/order\/[a-f0-9-]{36}$/.test(path)){
  if(!e.PANEL_PASSWORD||e.PANEL_PASSWORD.length<24)return plain('No disponible',404);
  const auth=req.headers.get('authorization')??'';let decoded='';
  try{if(auth.startsWith('Basic '))decoded=atob(auth.slice(6));}catch{}
  if(!eq(decoded,'juan:'+e.PANEL_PASSWORD))return plain('Acceso privado',401,{'WWW-Authenticate':'Basic realm="ASTRA Comercial", charset="UTF-8"'});
  if(path==='/panel'&&req.method==='GET')return root(e).fetch('https://state.internal/panel');
  if(path!=='/panel'&&req.method==='POST'){
   if(req.headers.get('origin')!==u.origin||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return plain('Origen no autorizado',403);
   let choice;try{choice=new URLSearchParams(new TextDecoder().decode(await limitedBody(req,256))).get('status');}catch{return plain('Solicitud inválida',400);}
   if(!['approved','rejected'].includes(choice))return plain('Acción inválida',400);
   const r=await root(e).fetch('https://state.internal'+path,{method:'POST',body:choice});
   return r.ok?new Response(null,{status:303,headers:{...noStore,Location:'/panel'}}):plain(await r.text(),r.status);
  }
 }
 return plain('No encontrado',404);
}};

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=t=>new Date(t).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
function panel(rows,handoffs,e){
 const df={pending:'Pendiente',approved:'Aprobado',rejected:'Rechazado'};
 const cards=rows.map(o=>'<article><h2>'+esc(df[o.status])+' · '+esc(o.id.slice(0,8))+'</h2><p>Cliente: +'+esc(o.client)+' · '+esc(time(o.created))+'</p><ul>'+o.items.map(x=>'<li>'+x.qty+' × '+esc(x.name)+' (#'+esc(x.code)+') · '+esc(money(x.total))+'</li>').join('')+'</ul><p>Total al preparar: '+esc(money(o.items.reduce((n,x)=>n+x.total,0)))+'</p>'+(o.status==='pending'?'<form method="post" action="/panel/order/'+esc(o.id)+'"><button name="status" value="approved">Aprobar</button> <button name="status" value="rejected">Rechazar</button></form>':'')+'</article>').join('');
 return new Response('<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ASTRA Comercial</title><style>body{font:16px system-ui;background:#eff4f9;color:#14233b;max-width:760px;margin:28px auto;padding:0 14px}article{background:white;padding:14px;margin:14px 0;border-radius:12px}button{font:inherit;padding:8px;border:1px solid #0e65ad;background:#e4f5ff;border-radius:7px;cursor:pointer}</style><h1>ASTRA Comercial</h1><p>Piloto privado. Aprobar acá no envía mensajes ni carga pedidos en Biani.</p><p>WhatsApp: '+(e.ENABLE_WEBHOOK==='yes'?'webhook habilitado':'desactivado')+' · OpenAI: '+(e.ENABLE_OPENAI==='yes'?'habilitado':'desactivado')+'</p><h2>Consultas para Juan</h2><ul>'+handoffs.map(x=>'<li>+'+esc(x.client)+' · '+esc(time(x.at))+' · '+esc(x.reason)+'</li>').join('')+'</ul><h2>Pedidos</h2>'+(cards||'<p>No hay borradores.</p>'),{headers:{...noStore,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}

export class AstraState {
 constructor(ctx,e){
  this.ctx=ctx;this.e=e;this.s=ctx.storage;this.sql=this.s.sql;
  this.sql.exec('CREATE TABLE IF NOT EXISTS inbox(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,received INTEGER NOT NULL,data TEXT,status TEXT NOT NULL); CREATE INDEX IF NOT EXISTS pending_idx ON inbox(status,seq); CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,status TEXT NOT NULL,data TEXT NOT NULL,created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS handoffs(client TEXT PRIMARY KEY,at INTEGER NOT NULL,reason TEXT NOT NULL); CREATE TABLE IF NOT EXISTS budgets(day TEXT PRIMARY KEY,used INTEGER NOT NULL);');
 }
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(path==='/queue'&&req.method==='POST'){
   const events=await req.json();
   this.s.transactionSync(()=>{for(const m of events)this.sql.exec("INSERT OR IGNORE INTO inbox(id,received,data,status) VALUES(?,?,?,'queued')",m.id,Date.now(),JSON.stringify(m));});
   if(!this.processing&&this.sql.exec("SELECT 1 FROM inbox WHERE status='queued' LIMIT 1").toArray().length)await this.s.setAlarm(Date.now()+30);
   return plain('OK');
  }
  if(path==='/panel'&&req.method==='GET'){
   const orders=this.sql.exec("SELECT status,data FROM orders WHERE created>? ORDER BY (status='pending') DESC,created DESC LIMIT 100",Date.now()-30*86400000).toArray().map(r=>({...JSON.parse(r.data),status:r.status}));
   return panel(orders,this.sql.exec('SELECT * FROM handoffs WHERE at>? ORDER BY at DESC LIMIT 40',Date.now()-30*86400000).toArray(),this.e);
  }
  if(/^\/panel\/order\/[a-f0-9-]{36}$/.test(path)&&req.method==='POST'){
   const id=path.split('/').at(-1),action=await req.text();
   if(!['approved','rejected'].includes(action))return plain('Acción inválida',400);
   if(action==='approved'){
    const row=this.sql.exec("SELECT data FROM orders WHERE id=? AND status='pending' AND created>?",id,Date.now()-30*86400000).toArray()[0];
    if(!row)return plain('El borrador ya fue revisado',409);
    const items=JSON.parse(row.data).items;
    try{
     const latest=snapshot(Object.fromEntries(items.map(x=>[x.code,x.qty])),await readCatalog(this.e));
     if(latest.some(x=>!items.some(y=>x.code===y.code&&x.cents===y.cents&&x.step===y.step)))return plain('La lista cambió. Pedí un borrador nuevo.',409);
    }catch{return plain('No fue posible validar la lista o los mínimos.',409);}
   }
   return this.sql.exec("UPDATE orders SET status=? WHERE id=? AND status='pending' RETURNING id",action,id).toArray().length?plain('OK'):plain('El borrador ya fue revisado',409);
  }
  return plain('No encontrado',404);
 }
 flag(to,reason,now){this.sql.exec('INSERT INTO handoffs VALUES(?,?,?) ON CONFLICT(client) DO UPDATE SET at=excluded.at,reason=excluded.reason',to,now,reason);}
 takeBudget(now){
  if(this.e.ENABLE_OPENAI!=='yes'||!this.e.OPENAI_API_KEY)return false;
  const cap=Number(this.e.OPENAI_DAILY_CALLS);if(!Number.isInteger(cap)||cap<1||cap>50)return false;
  const day=new Date(now).toISOString().slice(0,10);
  return this.sql.exec('INSERT INTO budgets VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',day,cap).toArray().length===1;
 }
 async alarm(){
  if(this.processing)return;
  this.processing=true;
  try{await this.drainOne();}
  finally{
   this.processing=false;
   const pending=this.sql.exec("SELECT 1 FROM inbox WHERE status='queued' LIMIT 1").toArray().length;
   await this.s.setAlarm(Date.now()+(pending?30:86400000));
  }
 }
 async drainOne(){
  const now=Date.now();
  this.s.transactionSync(()=>{
   for(const x of this.sql.exec("SELECT id,data FROM inbox WHERE status='processing' LIMIT 50").toArray()){
    const m=JSON.parse(x.data);this.flag(m.to,'Procesamiento interrumpido; revisar antes de volver a responder.',now);
    this.sql.exec("UPDATE inbox SET status='failed',data=NULL WHERE id=?",x.id);
   }
   this.sql.exec("DELETE FROM inbox WHERE received<?",now-86400000);
   this.sql.exec("DELETE FROM clients WHERE updated<?",now-30*86400000);
   this.sql.exec("DELETE FROM handoffs WHERE at<?",now-30*86400000);
   this.sql.exec("DELETE FROM orders WHERE created<?",now-30*86400000);
   this.sql.exec("DELETE FROM budgets WHERE day<?",new Date(now-3*86400000).toISOString().slice(0,10));
  });
  const row=this.sql.exec("SELECT id,data FROM inbox WHERE status='queued' ORDER BY seq LIMIT 1").toArray()[0];
  if(!row)return;
  await this.s.setAlarm(now+90000);
  const m=JSON.parse(row.data);
  this.sql.exec("UPDATE inbox SET status='processing' WHERE id=?",row.id);
  try{
   if(now-m.ts>3600000||this.e.ENABLE_WEBHOOK!=='yes'||!has(this.e.PILOT_NUMBERS,m.to)||has(this.e.BLOCKED_NUMBERS,m.to)){
    this.sql.exec("UPDATE inbox SET status='ignored',data=NULL WHERE id=?",row.id);
   }else await this.process(m,now);
  }catch{
   this.flag(m.to,'No se pudo completar una respuesta automática; revisar el último pedido.',now);
   this.sql.exec("UPDATE inbox SET status='failed',data=NULL WHERE id=?",row.id);
  }
 }
 async process(m,now){
  let text=m.text??'',out,intent;
  if(m.audio){
   if(this.takeBudget(now)){try{text=await transcribe(this.e,m.audio);}catch{}}
   if(!text){out='No pude interpretar el audio. ¿Me pasás los productos por escrito?';this.flag(m.to,'Audio no procesado.',now);}
  }
  if(!out){
   intent=localIntent(text);
   if(!intent&&this.takeBudget(now)){try{intent=await interpret(this.e,text);}catch{}}
   // Changes that confirm or discard a cart require a literal text command, never AI or an audio transcript.
   if(m.audio&&['submit','clear'].includes(intent?.action))intent=null;
   const row=this.sql.exec('SELECT data FROM clients WHERE id=? AND updated>?',m.to,now-30*86400000).toArray()[0];
   const st=row?JSON.parse(row.data):{cart:{}};
   out=await interact(st,intent,()=>readCatalog(this.e),now,crypto.randomUUID());
   this.s.transactionSync(()=>{
    if(st.newOrder){const {id,status,created}=st.newOrder;this.sql.exec('INSERT INTO orders VALUES(?,?,?,?)',id,status,JSON.stringify({...st.newOrder,client:m.to}),created);delete st.newOrder;}
    if(st.handoff){this.flag(m.to,'Pidió atención de Juan.',now);delete st.handoff;}
    this.sql.exec('INSERT INTO clients VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated',m.to,JSON.stringify(st),now);
   });
  }
  if(this.e.ENABLE_REPLIES==='yes'&&this.e.META_ACCESS_TOKEN){await reply(this.e,m.to,out);}
  this.sql.exec("UPDATE inbox SET status='done',data=NULL WHERE id=?",m.id);
 }
}
