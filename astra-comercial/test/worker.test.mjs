import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {sign} from '../src/worker.mjs';

test('Workers runtime: WhatsApp prueba, catálogo, audio, carrito aislado, repetición, aprobación y presupuesto', {timeout:30000}, async()=>{
 const mockPhone='123456789', mockWaba='123456781', a='5491111111111',b='5491111111112';
 const env={META_PHONE_ID:mockPhone,META_WABA_ID:mockWaba,PILOT_NUMBERS:a+','+b,
  META_APP_SECRET:'test-aaa-aaa-aaa-aaa-aaaaaaaaaaa',META_VERIFY_TOKEN:'test-bbb-bbb-bbb-bbb-bbbbbbbbbbb',
  PANEL_PASSWORD:'test-ccc-ccc-ccc-ccc-ccccccccccc',META_ACCESS_TOKEN:'mock',OPENAI_API_KEY:'mock',
  ENABLE_WEBHOOK:'yes',ENABLE_REPLIES:'yes',ENABLE_OPENAI:'yes',OPENAI_DAILY_CALLS:'2'};
 let price=101055;const sent=[];const ai=[];
 const outboundService=async req=>{
  const u=new URL(req.url);
  if(u.hostname==='pedidos.biani.com.ar'&&u.pathname==='/api/catalog'){
   return Response.json({capturedAt:new Date().toISOString(),stale:false,products:[{code:'1234',name:'Alfa. <i>Test</i>',price,min:2}]});
  }
  if(u.hostname==='graph.facebook.com'){
   if(u.pathname.endsWith('/messages')&&req.method==='POST'){
    sent.push(await req.json());return Response.json({messages:[{id:'wamid.mock.'+sent.length}]});
   }
   if(u.pathname.endsWith('/998877')&&u.searchParams.get('phone_number_id')===mockPhone)return Response.json({url:'https://lookaside.fbsbx.com/v1/test',file_size:4,mime_type:'audio/ogg'});
  }
  if(u.hostname==='lookaside.fbsbx.com')return new Response('fake',{headers:{'content-type':'audio/ogg'}});
  if(u.hostname==='api.openai.com'){
   ai.push(u.pathname);
   if(u.pathname.endsWith('/transcriptions')){
    const fd=await req.formData();assert.equal(fd.get('language'),'es');assert.equal(fd.get('file').name,'nota.ogg');
    return Response.json({text:'Agregá 2 1234'});
   }
   const d=await req.json();assert.equal(d.store,false);
   return Response.json({output:[{content:[{type:'output_text',text:'{"action":"add","items":[{"query":"1234","qty":2}]}'}]}]});
  }
  console.error('Unexpected outbound',req.method,u.toString());return new Response('Unexpected test network request',{status:500});
 };
 const modules=['worker','core','catalog','providers'].map(k=>({type:'ESModule',path:k+'.mjs',contents:readFileSync(new URL('../src/'+k+'.mjs',import.meta.url),'utf8')}));
 const mf=new Miniflare(convertV4MiniflareOptions({modules,cf:false,compatibilityDate:'2026-12-01',outboundService,durableObjects:{ASTRA_STATE:{className:'AstraState',useSQLite:true}},bindings:env}));
 const base='http://localhost',headers={authorization:'Basic '+btoa('juan:'+env.PANEL_PASSWORD)};
 const panel=()=>mf.dispatchFetch(base+'/panel',{headers});
 const ok=(count)=>async()=>{for(let i=0;i<55;i++){if(sent.length>=count)return;await wait(100);}assert.fail('No se procesó la cola: esperados '+count+', recibidos '+sent.length+' / '+await (await panel()).text());};
 let n=0;
 async function message(to,input,count,id='wamid.mock.in.'+ ++n){
  const t=typeof input==='string'?{type:'text',text:{body:input}}:{type:'audio',audio:{id:input.media}};
  const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:mockWaba,changes:[{field:'messages',value:{metadata:{phone_number_id:mockPhone},messages:[{from:to,id,timestamp:String(Math.floor(Date.now()/1000)),...t}]}}]}]});
  const res=await mf.dispatchFetch(base+'/webhook',{method:'POST',body,headers:{'x-hub-signature-256':await sign(env.META_APP_SECRET,new TextEncoder().encode(body))}});
  assert.equal(res.status,200);
  if(count)await ok(count)();
  return id;
 }
 const change=id=>mf.dispatchFetch(base+'/panel/order/'+id,{method:'POST',redirect:'manual',headers:{...headers,origin:base,'content-type':'application/x-www-form-urlencoded'},body:'status=approved'});
 try{
  assert.equal((await panel()).status,200);
  const id=await message(a,'agrega 2 1234',1);
  await message(a,'agrega 2 1234',null,id);
  await message(b,'carrito',2);
  assert.match(sent[1].text.body,/vacío/);
  await message(a,{media:'998877'},3);
  await message(a,'carrito',4);assert.match(sent[3].text.body,/4 ×/);
  await message(a,'CONFIRMAR',5);assert.match(sent[4].text.body,/Borrador/);
  let html=await (await panel()).text();assert.match(html,/&lt;i&gt;Test/);
  const order=html.match(/action="\/panel\/order\/([a-f0-9-]{36})"/)[1];
  price=120005;assert.equal((await change(order)).status,409);
  price=101055;assert.equal((await change(order)).status,303);
  assert.equal((await change(order)).status,409);
  assert.match(await (await panel()).text(),/Aprobado/);
  await message(b,'Mandame dos de las galletitas',6);
  assert.equal(sent[5].to,b);assert.match(sent[5].text.body,/Agregué/);
  await message(b,'Una frase ambigua',7);
  assert.match(sent[6].text.body,/Mandame el nombre/);
  assert.deepEqual(ai,['/v1/audio/transcriptions','/v1/responses']);
 }finally{await mf.dispose();}
});
