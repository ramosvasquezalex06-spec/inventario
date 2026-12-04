'use strict';
// Nube: Supabase es la fuente de verdad. IndexedDB guarda una copia local y una
// cola de operaciones ("ops") que se envían en orden y una sola vez.
var SB_URL="https://ymdemljuobbpquudkleb.supabase.co",SB_KEY="sb_publishable_uVlLurTiLAUp6YWwiNpa0g_S69d8AqO";
var NET_TIMEOUT=15000,pendingOps=0,REJECT_KEY='pa-rechazos';

function deviceName(){
 var saved=localStorage.getItem('pa-device');if(saved)return saved;
 var ua=navigator.userAgent,kind=/iPhone|iPad/.test(ua)?'iPhone/iPad':/Android/.test(ua)?'Celular Android':/Windows/.test(ua)?'Computador Windows':/Mac OS/.test(ua)?'Mac':'Equipo';
 var name=kind+' · '+uid().slice(0,4);localStorage.setItem('pa-device',name);return name;
}
function pRow(p){return {id:p.uid,codigo:p.code,codigo_barras:p.barcode||null,nombre:p.name||null,categoria:canonicalCategory(p.cat),precio:p.price,precio_venta:p.salePrice==null?null:p.salePrice,stock_minimo:minStock(p),stock:p.stock,deleted:!!p.deleted,created_at:iso(p.createdAt||Date.now()),updated_at:iso(p.updatedAt||Date.now())}}
function vRow(s){return {id:s.uid,venta_id:s.saleId||s.uid,producto_id:UU.test(s.pid||'')?s.pid:null,codigo:s.code,nombre:s.name||null,categoria:s.cat||'',cantidad:s.qty,precio:r2(s.price),total:saleCents(s)/100,costo:s.cost,fecha:iso(s.ts),deleted:!!s.deleted,created_at:iso(s.createdAt||s.ts),updated_at:iso(s.updatedAt||s.ts)}}
function mRow(m){return {id:m.uid,producto_id:UU.test(m.pid||'')?m.pid:null,codigo:m.code,nombre:m.name||null,categoria:m.cat||'',tipo:m.type,cantidad:m.qty,stock_antes:m.before,stock_despues:m.after,referencia:UU.test(m.ref||'')?m.ref:null,nota:m.note||'',fecha:iso(m.ts),created_at:iso(m.createdAt||m.ts),dispositivo:m.device||null,cambios:m.changes||null}}
function pLoc(r){return {uid:r.id,code:r.codigo,barcode:r.codigo_barras||'',name:r.nombre||'',cat:r.categoria||'',price:Number(r.precio),salePrice:r.precio_venta==null?null:Number(r.precio_venta),minStock:Number.isInteger(r.stock_minimo)?r.stock_minimo:3,stock:r.stock,cur:'BOB',deleted:!!r.deleted,createdAt:Date.parse(r.created_at),updatedAt:Date.parse(r.updated_at)}}
function vLoc(r){return {uid:r.id,saleId:r.venta_id,pid:r.producto_id||undefined,code:r.codigo,name:r.nombre||'',cat:r.categoria||'',qty:r.cantidad,price:Number(r.precio),total:r.total==null?r2(Number(r.precio)*r.cantidad):Number(r.total),cost:Number(r.costo),cur:'BOB',ccur:'BOB',ts:Date.parse(r.fecha),deleted:!!r.deleted,createdAt:Date.parse(r.created_at),updatedAt:Date.parse(r.updated_at)}}
function mLoc(r){return {uid:r.id,pid:r.producto_id||null,code:r.codigo,name:r.nombre||'',cat:r.categoria||'',type:r.tipo,qty:r.cantidad,before:r.stock_antes,after:r.stock_despues,ref:r.referencia||null,note:r.nota||'',actor:r.usuario_id||null,ts:Date.parse(r.fecha),createdAt:Date.parse(r.created_at),device:r.dispositivo||'',changes:r.cambios||null}}
// [almacén local, tabla en la nube, clave dentro de la operación, convertidor]
var STORES=[['items','productos','productos',pLoc],['sales','ventas','ventas',vLoc],['moves','movimientos','movimientos',mLoc]];

function pend(){return pendingOps}
async function countOps(){pendingOps=DB?(await all('ops')).length:0;return pendingOps}
function opIds(ops){var ids=new Set();ops.forEach(function(op){STORES.forEach(function(s){op[s[2]].forEach(function(r){ids.add(r.id)})})});return ids}

// Cambios guardados por versiones anteriores (marcados como pendientes pero sin operación).
async function adoptLegacy(){
 var queued=opIds(await all('ops'));
 function loose(rows){return rows.filter(function(r){return r._dirty&&!queued.has(r.uid)})}
 var lists={productos:loose(await all('items')).map(pRow),ventas:loose(await all('sales')).map(vRow),movimientos:loose(await all('moves')).map(mRow)};
 var chunks=[];Object.keys(lists).forEach(function(k){for(var i=0;i<lists[k].length;i+=100){var op={id:uid(),tipo:'pendientes-anteriores',modo:'absoluto',productos:[],ventas:[],movimientos:[],ts:Date.now()};op[k]=lists[k].slice(i,i+100);chunks.push(op)}});
 if(chunks.length)await new Promise(function(resolve,reject){var tr=DB.transaction('ops','readwrite');chunks.forEach(function(op){tr.objectStore('ops').add(op)});tr.oncomplete=resolve;tr.onerror=tr.onabort=function(){reject(tr.error)}});
 await countOps();
}

// Retira una operación de la cola y marca como limpias las filas que ya no esperan envío.
// "replace" (solo en rechazos) trae lo que la nube tiene para esas filas.
function finishOp(op,replace){return new Promise(function(resolve,reject){
 var tr=DB.transaction(['ops','items','sales','moves'],'readwrite'),queue=tr.objectStore('ops');
 queue.delete(op.seq);
 var rest=queue.getAll();
 rest.onsuccess=function(){
  var busy=opIds(rest.result);
  STORES.forEach(function(s){
   var ids=new Set(op[s[2]].map(function(r){return r.id}));if(!ids.size)return;
   var store=tr.objectStore(s[0]),req=store.getAll();
   req.onsuccess=function(){req.result.forEach(function(row){
    if(!ids.has(row.uid)||busy.has(row.uid))return;
    var fix=replace&&replace[s[0]];
    if(fix&&fix.has(row.uid)){var remote=fix.get(row.uid);if(!remote){store.delete(row.id);return}var next=s[3](remote);next.id=row.id;next._dirty=0;next._rev=row._rev||0;store.put(next);return}
    row._dirty=0;store.put(row);
   })};
  });
 };
 tr.oncomplete=function(){pendingOps=Math.max(0,pendingOps-1);resolve()};tr.onerror=tr.onabort=function(){reject(tr.error)};
})}

// Errores que no se arreglan reintentando (regla de la base de datos).
function isPermanent(e){var c=String(e&&e.code||'');return (c==='P0001'&&!/PA_AUTH/.test(e.message||''))||/^(22|23)/.test(c)}
function rejectionText(op,e){
 var stock=/PA_STOCK\|([^|]*)\|(\d+)/.exec(e.message||''),what=({venta:'Una venta',anulacion:'Una anulación',entrada:'Una entrada de stock',ajuste:'Un ajuste de stock',alta:'Un producto nuevo',eliminacion:'Un archivado'})[op.tipo]||'Un cambio';
 var when=new Date(op.ts).toLocaleString('es-BO',{dateStyle:'short',timeStyle:'short'});
 if(stock)return what+' del '+when+' no se registró: '+stock[1]+' solo tiene '+stock[2]+' unidades en la nube (se vendió o ajustó en otro dispositivo).';
 var first=op.productos[0]||op.ventas[0]||{};
 return what+' del '+when+' fue rechazado por la nube y no se guardó ('+(first.codigo||'sin código')+').';
}
function rejections(){try{return JSON.parse(localStorage.getItem(REJECT_KEY)||'[]')}catch(e){return []}}
function renderNotice(){
 var list=rejections();$('rejected').hidden=!list.length;
 $('rejectedList').innerHTML=list.map(function(r){return '<li>'+esc(r.text)+'</li>'}).join('');
}
// La nube rechazó la operación: se vuelve a lo que la nube tiene para esas filas.
async function rejectOp(op,error){
 var replace={};
 for(var s of STORES){
  var ids=op[s[2]].map(function(r){return r.id});if(!ids.length)continue;
  var map=new Map(ids.map(function(i){return [i,null]}));
  for(var i=0;i<ids.length;i+=100){var res=await sb.from(s[1]).select('*').in('id',ids.slice(i,i+100));if(res.error)throw res.error;res.data.forEach(function(r){map.set(r.id,r)})}
  replace[s[0]]=map;
 }
 var list=rejections();list.push({t:Date.now(),text:rejectionText(op,error)});localStorage.setItem(REJECT_KEY,JSON.stringify(list.slice(-20)));
 await finishOp(op,replace);renderNotice();toast(list[list.length-1].text);
}
async function push(){
 var ops=await all('ops');pendingOps=ops.length;
 for(var op of ops){
  var payload=copy(op);delete payload.seq;
  var result=await sb.rpc('pa_aplicar',{op:payload});
  if(result.error){if(!isPermanent(result.error))throw result.error;await rejectOp(op,result.error)}
  else await finishOp(op);
  stat();
 }
}
function applyRemote(storeName,rows,mapper){return new Promise(function(resolve,reject){
 var tr=DB.transaction(storeName,'readwrite'),store=tr.objectStore(storeName),req=store.getAll(),skipped=false;
 // La nube manda, salvo en las filas con cambios que aún esperan envío.
 req.onsuccess=function(){var map=new Map(req.result.map(function(row){return [row.uid,row]}));rows.forEach(function(rawRow){var row=mapper(rawRow),old=map.get(row.uid);if(old&&old._dirty){skipped=true;return}row._dirty=0;row._rev=old?old._rev||0:0;if(old)row.id=old.id;var put=store.put(row);if(!old)put.onsuccess=function(){row.id=put.result};map.set(row.uid,row)})};
 tr.oncomplete=function(){resolve(skipped)};tr.onerror=tr.onabort=function(){reject(tr.error)};
})}
function refreshViews(){
 render();renderS();if(!$('cart').contains(document.activeElement))rcart();else calc();if($('movementDialog').open)renderMovements();
}
async function pull(){
 var received=0;
 for(var s of STORES){
  var key='pa-cursor-v18:'+usr.id+':'+s[1],last=localStorage.getItem(key)||'1970-01-01T00:00:00.000Z',maximum=last,rows=[];
  for(var offset=0;;offset+=1000){var result=await sb.from(s[1]).select('*').gte('synced_at',last).order('synced_at').order('id').range(offset,offset+999);if(result.error)throw result.error;rows=rows.concat(result.data||[]);if((result.data||[]).length<1000)break}
  rows.forEach(function(r){if(Date.parse(r.synced_at)>Date.parse(maximum))maximum=r.synced_at});
  // La consulta incluye la última fila ya vista: solo cuenta lo realmente nuevo.
  if(maximum!==last)received++;
  var skipped=await applyRemote(s[0],rows,s[3]);if(!skipped)localStorage.setItem(key,maximum);
 }
 items=liveOnly(await all('items'));sales=liveS(await all('sales'));moves=await all('moves');refreshViews();
}

function isSchemaError(e){return /42P01|42703|42883|PGRST202|PGRST204|PGRST205/.test(e&&e.code||'')||/schema cache|does not exist|could not find.*column|relation .*exist/i.test(e&&e.message||'')}
function isNetworkError(e){return /failed to fetch|network|abort|timeout|load failed|connection|unavailable|50[234]/i.test((e&&e.name||'')+' '+(e&&e.message||''))}
function errTxt(e){
 if(isSchemaError(e))return 'Falta aplicar una actualización en Supabase. Tus cambios siguen guardados en este dispositivo.';
 if(e&&e.localMessage)return e.localMessage;
 if(/jwt|session|token|expired|PA_AUTH/i.test(e&&e.message||''))return 'Tu sesión caducó. Cierra sesión y vuelve a entrar; tus cambios se conservan.';
 if(e&&e.code==='42501')return 'Esta cuenta no tiene permiso para guardar. Entra con la cuenta de la tienda.';
 if(isNetworkError(e))return 'No hay conexión con la nube. Tus cambios están guardados y se enviarán solos.';
 return 'No se pudo sincronizar'+(e&&e.code?' (error '+e.code+')':'')+'. Se volverá a intentar solo.';
}
async function checkSchema(){
 if(schemaChecked)return;
 for(var pair of [['productos','id,codigo_barras'],['ventas','id,total,nombre'],['movimientos','id,dispositivo,cambios']]){var result=await sb.from(pair[0]).select(pair[1]).limit(1);if(result.error)throw result.error}
 schemaChecked=true;
}
function sync(){
 if(syncPromise)return syncPromise;
 if(!sb||!usr||!DB||!navigator.onLine){stat();return Promise.resolve(false)}
 if(needMig()){stt.err='Convierte los precios a bolivianos para completar el respaldo.';stat();return Promise.resolve(false)}
 syncing=true;stt.err='';stat();
 var failed=false;
 syncPromise=(async function(){var account=usr.id;
  try{var auth=await withTimeout(sb.auth.getSession(),NET_TIMEOUT);if(!auth.data||!auth.data.session||auth.data.session.user.id!==account)throw {localMessage:'Tu sesión caducó. Cierra sesión y vuelve a entrar; tus cambios se conservan.'};
   await checkSchema();await adoptLegacy();await push();await pull();await countOps();
   if(usr&&usr.id===account&&!pend()){stt.t=Date.now();stt.snapshot=Object.assign({t:stt.t},dataCounts());localStorage.setItem('pa-cloud-v18:'+account,JSON.stringify(stt.snapshot));return true}
   return false;
  }catch(e){failed=true;if(isSchemaError(e))schemaChecked=false;stt.err=errTxt(e);try{await countOps()}catch(x){}return false}
  finally{syncing=false;syncPromise=null;stat();if(!failed&&pend()&&navigator.onLine)qsync()}
 })();return syncPromise;
}
function qsync(){clearTimeout(qt);qt=setTimeout(sync,900);stat()}
async function manualSync(){if(!navigator.onLine){toast('Sin conexión. Los cambios se enviarán al reconectar.');stat();return}var ok=await sync();toast(ok?'Todo sincronizado con la nube.':stt.err||'Quedan cambios pendientes. Se seguirán sincronizando.');info()}

function withTimeout(promise,ms){return new Promise(function(resolve,reject){var t=setTimeout(function(){reject(new Error('timeout'))},ms);promise.then(function(v){clearTimeout(t);resolve(v)},function(e){clearTimeout(t);reject(e)})})}
// Ninguna petición puede quedarse colgada.
function timedFetch(input,options){var c=new AbortController(),t=setTimeout(function(){c.abort()},NET_TIMEOUT);return fetch(input,Object.assign({},options,{signal:c.signal})).finally(function(){clearTimeout(t)})}
function mkSb(){try{if(window.supabase)sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false},global:{fetch:timedFetch}})}catch(e){sb=null}}

function connection(){
 if(!navigator.onLine)return ['off',pend()?'Sin conexión · '+pend():'Sin conexión'];
 if(syncing)return ['busy','Sincronizando…'];
 if(stt.err)return ['err',pend()?'Error · '+pend():'Error'];
 if(pend())return ['busy',pend()+' por enviar'];
 return usr&&stt.snapshot?['ok','Sincronizado']:['busy','Conectando…'];
}
function cloudDescription(){
 if(!DB)return 'El almacenamiento local no está disponible.';
 if(!usr)return 'Inicia sesión para respaldar tus datos.';
 if(syncing)return 'Sincronizando con la nube…';
 if(!navigator.onLine)return 'Sin conexión · '+(pend()?pend()+' cambios pendientes. Se enviarán solos.':'Puedes seguir trabajando.');
 if(stt.err)return stt.err;
 if(pend())return pend()+' cambios pendientes de subir.';
 if(stt.snapshot)return 'Sincronizado · '+new Date(stt.snapshot.t).toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit'})+' · '+stt.snapshot.products+' productos · '+stt.snapshot.sales+' ventas';
 return 'Esperando confirmar el respaldo en la nube.';
}
function stat(){
 if(!$('stl'))return;
 var c=connection();
 $('stl').innerHTML='<span class="status-dot '+(c[0]==='ok'?'':'pending')+'" aria-hidden="true"></span><span>'+esc(cloudDescription())+'</span>';
 $('conn').dataset.state=c[0];$('connText').textContent=c[1];
 ['sy','conn'].forEach(function(id){$(id).disabled=syncing||!usr;$(id).setAttribute('aria-busy',String(syncing))});
 $('syncButtonText').textContent=syncing?'Sincronizando…':'Sincronizar ahora';info();
}

function wipeLocal(){return new Promise(function(resolve,reject){
 var tr=DB.transaction(['items','sales','moves','ops'],'readwrite');['items','sales','moves','ops'].forEach(function(n){tr.objectStore(n).clear()});
 tr.oncomplete=function(){Object.keys(localStorage).filter(function(k){return k.indexOf('pa-cursor-')===0}).forEach(function(k){localStorage.removeItem(k)});localStorage.removeItem(REJECT_KEY);pendingOps=0;resolve()};tr.onerror=tr.onabort=function(){reject(tr.error)};
})}
// Los datos locales pertenecen a una cuenta: nunca se mezclan ni se suben a otra.
async function claimDevice(user){
 var owner=localStorage.getItem('pa-owner');
 if(owner&&owner!==user.id){
  await countOps();
  if(pend()){try{await sb.auth.signOut({scope:'local'})}catch(e){}showLogin('Este dispositivo tiene cambios sin subir de otra cuenta. Entra primero con esa cuenta para no perderlos.');return false}
  await wipeLocal();cart=[];await reload();
 }
 localStorage.setItem('pa-owner',user.id);return true;
}
async function showApp(user){
 if(DB&&!(await claimDevice(user)))return;
 usr=user;schemaChecked=false;stt.err='';stt.snapshot=null;stt.t=0;
 try{localStorage.setItem('inv-u',JSON.stringify({id:user.id,email:user.email}));stt.snapshot=JSON.parse(localStorage.getItem('pa-cloud-v18:'+user.id)||'null');stt.t=stt.snapshot?stt.snapshot.t:0}catch(e){}
 $('au').style.display='none';$('app').style.display='';$('usl').textContent=user.email||'Cuenta conectada';$('deviceName').value=deviceName();
 if(DB)await countOps();renderNotice();stat();sync();
}
function showLogin(message){closeAllDialogs();usr=null;stt.snapshot=null;stt.t=0;$('app').style.display='none';$('au').style.display='flex';$('am').textContent=message||'';stat()}
async function authBoot(){
 mkSb();var cached=null;try{cached=JSON.parse(localStorage.getItem('inv-u')||'null')}catch(e){}
 var session=null;
 if(sb){try{sb.auth.onAuthStateChange(function(event){if(event==='SIGNED_OUT'&&usr){localStorage.removeItem('inv-u');setTimeout(function(){showLogin('Tu sesión terminó. Inicia sesión otra vez.')},0)}});var response=await withTimeout(sb.auth.getSession(),5000);session=response.data&&response.data.session}catch(e){}}
 if(session){await showApp(session.user);return}
 // Sin internet (o con la nube caída) se abre con la copia local de la última cuenta.
 if(cached&&cached.id&&(!navigator.onLine||!sb||!(await reach()))){await showApp(cached);return}
 showLogin(sb?'':'No se pudo cargar el acceso. Revisa internet y recarga la app.');
}
function reach(){return new Promise(function(resolve){var c=new AbortController(),timer=setTimeout(function(){c.abort()},4000);fetch(SB_URL+'/auth/v1/health',{headers:{apikey:SB_KEY},signal:c.signal}).then(function(r){clearTimeout(timer);resolve(r.ok)},function(){clearTimeout(timer);resolve(false)})})}
async function login(){
 var email=$('ae').value.trim(),password=$('ap').value;if(!email||!password){say('am','Escribe tu correo y contraseña.');return}if(!sb){say('am','Revisa internet y recarga la app.');return}
 if(!navigator.onLine){say('am','Sin conexión. Para iniciar sesión necesitas internet.');return}
 $('ab').disabled=true;$('am').textContent='Entrando…';
 try{var r=await sb.auth.signInWithPassword({email:email,password:password});if(r.error){$('am').textContent=/Invalid login credentials/i.test(r.error.message)?'Revisa el correo y la contraseña.':/Email not confirmed/i.test(r.error.message)?'Confirma tu correo para continuar.':'No se pudo conectar con la cuenta. Revisa tu internet e inténtalo de nuevo.'}else{$('ap').value='';$('am').textContent='';await showApp(r.data.user)}}catch(e){$('am').textContent='No se pudo conectar. Inténtalo de nuevo.'}finally{$('ab').disabled=false}
}
async function logout(){if(pend()&&!confirm('Hay '+pend()+' cambios pendientes de subir. ¿Cerrar sesión? Se conservarán en este dispositivo.'))return;localStorage.removeItem('inv-u');usr=null;try{if(sb)await withTimeout(sb.auth.signOut({scope:'local'}),5000)}catch(e){}showLogin()}

// Las versiones nuevas se instalan solas; la página se recarga cuando no estorba.
function busyUser(){var el=document.activeElement;return cart.length>0||!!document.querySelector('dialog[open]')||saleSaving||productSaving||!!(el&&/INPUT|TEXTAREA/.test(el.tagName)&&el.value)}
function startUpdates(){
 if(!('serviceWorker' in navigator)||!location.protocol.startsWith('http'))return;
 var had=!!navigator.serviceWorker.controller,reloading=false,waiting=false;
 function apply(){if(reloading)return;if(busyUser()){$('updateBar').hidden=false;if(!waiting){waiting=true;setTimeout(function(){waiting=false;apply()},10000)}return}reloading=true;location.reload()}
 navigator.serviceWorker.addEventListener('controllerchange',function(){if(had)apply();had=true});
 $('updateNow').onclick=function(){reloading=true;location.reload()};
 navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(function(reg){
  function check(){if(navigator.onLine)reg.update().catch(function(){})}
  document.addEventListener('visibilitychange',function(){if(!document.hidden)check()});setInterval(check,15*60000);
 }).catch(function(){toast('La app funciona, pero no se pudo activar el modo sin conexión.')});
}
