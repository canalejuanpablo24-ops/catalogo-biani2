// Deterministic order rules. All amounts are integer ARS cents.
export const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const money=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(n/100);
export function match(rows,q){
 const a=norm(q); if(!a)return [];
 const code=a.match(/^(?:(?:codigo|sku) )?(\d+)$/)?.[1];
 const sku=code&&rows.find(x=>x.code===code); if(code)return sku?[sku]:[];
 const exact=rows.filter(x=>norm(x.name)===a); if(exact.length)return exact.slice(0,5);
 const canon=t=>({alfajor:'alfa',alfajores:'alfa',galletitas:'galletita',gomitas:'gomita',chupetines:'chupetin',saquitos:'saquito'})[t]??t;
 const ts=a.split(' ').filter(t=>!['de','del','la','el','los','las'].includes(t)).map(canon);
 if(!ts.length)return [];
 return rows.filter(x=>{const terms=new Set(norm(x.name+' '+(x.keywords??'')).split(' ').map(canon));return ts.every(t=>terms.has(t));}).slice(0,5);
}
export function snapshot(cart,rows){
 const by=new Map(rows.map(p=>[p.code,p]));
 return Object.entries(cart).map(([code,qty])=>{
  const p=by.get(code);
  if(!p||p.unavailable||!Number.isSafeInteger(p.cents)||p.cents<=0||!Number.isSafeInteger(p.step)||p.step<1||qty<p.step||qty%p.step!==0)throw Error('Revisá el código '+code+': cambió el precio, el mínimo o la disponibilidad publicada.');
  return {...p,qty,total:qty*p.cents};
 });
}
export function orderText(items){
 return items.map(p=>p.qty+' × '+p.name+' (#'+p.code+') — '+money(p.total)).join('\n')+'\nTotal: '+money(items.reduce((n,p)=>n+p.total,0));
}
export function localIntent(text){
 const n=norm(text);
 if(/^(confirmar|confirmo|enviar pedido|listo confirma)( pedido)?$/.test(n))return {action:'submit',items:[]};
 if(/^(carrito|ver carrito|mi carrito|total)$/.test(n))return {action:'cart',items:[]};
 if(/^(vaciar carrito|borrar carrito)$/.test(n))return {action:'clear',items:[]};
 if(/^(hola|buen dia|buenas|buenas tardes|buenas noches)$/.test(n))return {action:'greet',items:[]};
 if(/^(juan|hablar con juan|ayuda humana|stock|entrega|pago)$/.test(n))return {action:'human',items:[]};
 const m=text.trim().match(/^(precio(?: de)?|busca(?:me)?|agreg[aá](?:me)?|sum[aá](?:me)?|quita(?:me)?|sac[aá](?:me)?)\s+(?:(\d+)\s+)?(.+)$/i);
 if(m)return {action:/^precio|^busca/i.test(m[1])?'lookup':/^ag|^sum/i.test(m[1])?'add':'remove',items:[{query:m[3],qty:m[2]?Number(m[2]):null}]};
 return null;
}
export async function interact(st,intent,readCatalog,now,id){
 if(!intent||!['greet','human','cart','clear','lookup','add','remove','submit'].includes(intent.action))return 'Mandame el nombre o código de un producto. También podés escribir «carrito» o «hablar con Juan».';
 const cart=st.cart;
 if(intent.action==='greet')return 'Hola, soy ASTRA, el asistente de Juan. Puedo consultar el catálogo y preparar tu pedido para que Juan lo revise.';
 if(intent.action==='human'){st.handoff=now;return 'Dejé la consulta marcada para Juan. Él confirma stock físico, entrega y condiciones.';}
 if(intent.action==='clear'){st.cart={};delete st.quote;return 'Vacié el carrito.';}
 let rows;try{rows=await readCatalog();}catch{return 'Ahora no pude verificar la lista de precios y mínimos. Tu carrito sigue guardado; probá de nuevo en un rato.';}
 if(intent.action==='cart'||intent.action==='submit'){
  if(!Object.keys(cart).length)return intent.action==='submit'&&st.lastOrder?'Ya hay un borrador para Juan: '+st.lastOrder+'.':'Tu carrito está vacío.';
  let items;try{items=snapshot(cart,rows);}catch(e){return e.message;}
  const summary=orderText(items);
  const quoted=JSON.stringify(items.map(x=>[x.code,x.qty,x.cents,x.step]));
  if(intent.action==='submit'&&st.quote!==quoted){st.quote=quoted;return 'Revisá este total actualizado antes de confirmar:\n'+summary+'\nSi está bien, escribí CONFIRMAR.';}
  if(intent.action==='cart'){st.quote=quoted;return summary+'\nPara dejárselo a Juan, escribí CONFIRMAR.';}
  st.newOrder={id,status:'pending',items,created:now};
  st.lastOrder=id;st.cart={};delete st.quote;
  return 'Borrador '+id+' guardado para aprobación de Juan. No es un pedido confirmado.\n'+summary;
 }
 const lines=[];
 for(const item of (Array.isArray(intent.items)?intent.items:[]).slice(0,12)){
  const q=String(item.query??'').trim().slice(0,130);
  if(!q)continue;
  const pack=match(rows,q);
  if(!pack.length){lines.push('No encontré '+q+'. Pasame marca, presentación o código.');continue;}
  if(intent.action==='lookup'||pack.length>1){
   lines.push(...pack.map(p=>p.name+' (#'+p.code+') · '+(p.unavailable?'no disponible en catálogo':p.cents&&p.step?money(p.cents)+' por presentación de lista · mínimo/múltiplo '+p.step:'precio o mínimo sin verificar')));
   if(intent.action!=='lookup')lines.push('Indicame el código exacto para cambiar el carrito.');
   continue;
  }
  const p=pack[0];
  if(intent.action==='remove'){delete cart[p.code];delete st.quote;lines.push('Quité '+p.name+'.');continue;}
  if(p.unavailable||!p.cents||!p.step){lines.push('No agregué '+p.name+': datos de venta no verificados o no disponible.');continue;}
  const qty=item.qty;
  const next=(cart[p.code]??0)+qty;
  if(!Number.isSafeInteger(qty)||qty<p.step||qty%p.step||next>10000){lines.push('Para '+p.name+' indicá cantidad en múltiplos de '+p.step+'.');continue;}
  if(!cart[p.code]&&Object.keys(cart).length>=20){lines.push('El carrito admite hasta 20 productos.');break;}
  cart[p.code]=next;delete st.quote;lines.push('Agregué '+qty+' × '+p.name+' · '+money(qty*p.cents)+'.');
 }
 return lines.join('\n')||'Decime qué producto buscás e indicame la cantidad.';
}
