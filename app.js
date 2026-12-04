'use strict';
// Una sola dirección de publicación: cualquier copia antigua en Netlify envía aquí.
var APP_URL='https://ramosvasquezalex06-spec.github.io/inventario/';
if(/.netlify.app$/i.test(location.hostname))location.replace(APP_URL);
var $=function(id){return document.getElementById(id)};
var DB=null,items=[],gone=[],sales=[],goneS=[],moves=[],cart=[],usr=null,sb=null;
var PG=40,shown=PG,SP=20,sSh=SP,rg='d',editId=null,addU=null,activeCategory=null,categoryOptions=[],saleSaving=false,productSaving=false,reviewedSale='';
var syncing=false,qt=null,syncPromise=null,stt={err:'',t:0,snapshot:null},schemaChecked=false;
var AUDIT_START_KEY='pa-audit-start-v18',MOVEMENT_PAGE=60,movementShown=MOVEMENT_PAGE,movementProduct=null;
var UU=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var PRICE_FACTOR=1.8,MAX_MONEY=9999999999.99,MAX_STOCK=2147483647;
function uid(){return crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,function(c){return (c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16)})}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function up(s){return String(s==null?'':s).trim().toUpperCase()}
function nrm(s){return String(s==null?'':s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function r2(n){return Math.round((Number(n)+Number.EPSILON)*100)/100}
function cents(n){return Math.round(Number(n)*100)}
function num(value){
 var s=String(value==null?'':value).trim().replace(/\s/g,'');
 if(s.indexOf(',')>=0&&s.indexOf('.')>=0){s=s.lastIndexOf(',')>s.lastIndexOf('.')?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'')}
 else s=s.replace(',','.');
 return /^-?\d+(?:\.\d{1,2})?$/.test(s)&&Number.isFinite(Number(s))?Number(s):NaN;
}
function quantity(value){var s=String(value==null?'':value).trim();return /^\d+$/.test(s)&&Number(s)<=MAX_STOCK?Number(s):NaN}
function validMoney(n){return Number.isFinite(n)&&n>=0&&n<=MAX_MONEY}
function fmt(n){return Number(n||0).toLocaleString('es-ES',{maximumFractionDigits:2})}
function bs(n){return Number(n||0).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' Bs'}
function iso(t){return new Date(t).toISOString()}
function stamp(old){return Math.max(Date.now(),Number(old||0)+1)}
function copy(o){return JSON.parse(JSON.stringify(o))}
function find(code){return items.find(function(p){return up(p.code)===up(code)})}
function byU(id){return items.find(function(p){return p.uid===id})}
function liveOnly(rows){gone=rows.filter(function(p){return p.deleted});return rows.filter(function(p){return !p.deleted})}
function liveS(rows){goneS=rows.filter(function(s){return s.deleted});return rows.filter(function(s){return !s.deleted})}
function recommended(p){return r2(p.price*PRICE_FACTOR)}
function sellingPrice(p){return p.salePrice!=null&&validMoney(Number(p.salePrice))?Number(p.salePrice):recommended(p)}
function minStock(p){return Number.isInteger(p.minStock)&&p.minStock>=0?p.minStock:3}
function isLow(p){return p.stock<minStock(p)}
function saleCents(s){return s.total!=null&&Number.isFinite(Number(s.total))?cents(s.total):Math.round(Number(s.price)*Number(s.qty)*100)}
function saleCostCents(s){return cents(s.cost)*s.qty}
function dateText(ts){return new Date(ts).toLocaleString('es-BO',{dateStyle:'short',timeStyle:'short'})}
function icon(name){return '<svg class="ic" aria-hidden="true"><use href="#pa-'+name+'"/></svg>'}
function toast(t){var e=$('toast');e.textContent=t;clearTimeout(e._t);if(t)e._t=setTimeout(function(){e.textContent=''},7000)}
function say(id,t){var e=$(id);e.textContent=t;clearTimeout(e._t);if(t){if(e.offsetParent===null&&id!=='saleFeedback')toast(t);e._t=setTimeout(function(){e.textContent=''},10000)}}
function openDialog(id){var d=$(id);if(!d.open)d.showModal()}
function closeDialog(id){if((id==='saleDialog'&&saleSaving)||(id==='productDialog'&&productSaving))return;var d=$(id);if(d.open)d.close()}
function closeAllDialogs(){document.querySelectorAll('dialog[open]').forEach(function(d){d.close()})}

function openDB(){return new Promise(function(resolve,reject){
 var req=indexedDB.open('inventario-db',4);
 req.onupgradeneeded=function(){var d=req.result;['items','sales','moves'].forEach(function(name){if(!d.objectStoreNames.contains(name))d.createObjectStore(name,{keyPath:'id',autoIncrement:true})});if(!d.objectStoreNames.contains('ops'))d.createObjectStore('ops',{keyPath:'seq',autoIncrement:true})};
 req.onsuccess=function(){var d=req.result;d.onversionchange=function(){d.close();toast('La app se actualizó en otra pestaña. Recarga esta página.')};resolve(d)};
 req.onerror=function(){reject(req.error)};req.onblocked=function(){reject(new Error('Cierra otras pestañas de Punto Audio y vuelve a abrir.'))};
})}
function all(name){return new Promise(function(resolve,reject){var r=DB.transaction(name).objectStore(name).getAll();r.onsuccess=function(){resolve(r.result)};r.onerror=function(){reject(r.error)}})}
async function reload(){items=liveOnly(await all('items'));sales=liveS(await all('sales'));moves=await all('moves');render();renderS();rcart();info();if($('movementDialog').open)renderMovements()}
function raw(a,b,m){return new Promise(function(resolve,reject){
 var tr=DB.transaction(['items','sales','moves'],'readwrite');
 [[a,'items'],[b,'sales'],[m||[],'moves']].forEach(function(pair){pair[0].forEach(function(row){var req=tr.objectStore(pair[1]).put(copy(row));if(row.id==null)req.onsuccess=function(){row.id=req.result}})});
 tr.oncomplete=resolve;tr.onerror=tr.onabort=function(){reject(tr.error||new Error('No se pudo guardar.'))};
})}
// Guarda productos, ventas, movimientos y la operación a enviar en una sola transacción.
function productChanges(before,p){
 var fields={code:'Código',barcode:'Código de barras',name:'Nombre',cat:'Categoría',price:'Costo',salePrice:'Precio de venta',minStock:'Aviso de stock',stock:'Stock',deleted:'Archivado'},out={},n=0;
 Object.keys(fields).forEach(function(k){var a=before[k]==null?'':before[k],b=p[k]==null?'':p[k];if(k==='deleted'){a=!!a;b=!!b}if(a!==b){out[fields[k]]=[a,b];n++}});
 return n?out:null;
}
function tx(products,lines,unused,meta){
 if(!DB)return Promise.reject(new Error('El almacenamiento local no está disponible.'));
 return new Promise(function(resolve,reject){
  var tr=DB.transaction(['items','sales','moves','ops'],'readwrite'),journal=[];
  var ps=tr.objectStore('items'),ss=tr.objectStore('sales'),ms=tr.objectStore('moves'),queue=tr.objectStore('ops');
  var type=meta&&meta.type,op={id:uid(),tipo:type||'cambio',modo:type==='importacion'||type==='restauracion'?'fijar':'delta',productos:[],ventas:[],movimientos:[],ts:Date.now()};
  function journalAdd(event){var mr=ms.put(copy(event));mr.onsuccess=function(){event.id=mr.result};journal.push(event);op.movimientos.push(mRow(event))}
  function putProduct(task,before){
   var p=task.row,req=ps.put(p);if(task.live.id==null)req.onsuccess=function(){task.live.id=req.result};
   // "delta" es el ajuste manual de stock; lo vendido o anulado lo calcula la nube con las ventas.
   var row=pRow(p);row.delta=type==='venta'||type==='anulacion'||!before?0:Number(p.stock)-Number(before.stock);op.productos.push(row);
   if(!type)op.tipo=!before?'alta':row.delta>0?'entrada':row.delta<0?'ajuste':'edicion';
   if(meta){
    var previous=before&&!before.deleted?Number(before.stock):0,next=p.deleted?0:Number(p.stock),delta=next-previous;
    journalAdd({uid:uid(),pid:p.uid,code:p.code,name:p.name||'',cat:p.cat||'',type:type||(!before?'alta':delta>0?'entrada':delta<0?'ajuste':'edicion'),qty:delta,before:previous,after:next,ref:meta.ref||null,note:meta.note||'',actor:usr?usr.id:null,device:deviceName(),changes:before?productChanges(before,p):null,ts:Date.now(),createdAt:Date.now(),_dirty:1,_rev:1});
   }
  }
  var queued=products.map(function(p){p._dirty=1;p._rev=(p._rev||0)+1;return {live:p,row:copy(p)}});
  queued.forEach(function(task){if(task.row.id!=null){var get=ps.get(task.row.id);get.onsuccess=function(){putProduct(task,get.result)}}else putProduct(task,null)});
  lines.forEach(function(s){s._dirty=1;s._rev=(s._rev||0)+1;var req=ss.put(copy(s));if(s.id==null)req.onsuccess=function(){s.id=req.result};op.ventas.push(vRow(s))});
  ((meta&&meta.extraMoves)||[]).forEach(function(m){m._dirty=1;m._rev=1;journalAdd(m)});
  // Las peticiones se atienden en orden: aquí ya se leyeron los productos anteriores.
  var last=queue.count();last.onsuccess=function(){if(op.productos.length||op.ventas.length||op.movimientos.length)queue.add(op)};
  tr.oncomplete=function(){pendingOps++;moves=moves.concat(journal);resolve();qsync();if($('movementDialog').open)renderMovements()};
  tr.onerror=tr.onabort=function(){reject(tr.error||new Error('No se pudo guardar.'))};
 });
}
async function upgradeLocal(){
 var changed=[],changedSales=[],remap=new Map(),groupIds=new Map();
 items.concat(gone).forEach(function(p){
  var dirty=false,oldId=p.uid;
  if(!UU.test(p.uid||'')){p.uid=uid();if(oldId)remap.set(oldId,p.uid);dirty=true}
  if(!Number.isFinite(p.price)){p.price=num(p.price)||0;dirty=true}
  if(!Number.isInteger(p.stock)){p.stock=quantity(p.stock)||0;dirty=true}
  if(p.cur!=='USD'&&p.cur!=='BOB'){p.cur='BOB';dirty=true}
  var defaults=p.salePrice===undefined||p.minStock===undefined||p.barcode===undefined;if(p.barcode===undefined)p.barcode='';
  if(p.salePrice===undefined)p.salePrice=null;if(p.minStock===undefined)p.minStock=3;
  if(dirty){p.updatedAt=stamp(p.updatedAt);p._dirty=1;p._rev=(p._rev||0)+1}
  if(dirty||defaults)changed.push(p);
 });
 sales.concat(goneS).forEach(function(s){
  var dirty=false;
  if(remap.has(s.pid)){s.pid=remap.get(s.pid);dirty=true}
  if(!UU.test(s.uid||'')){s.uid=uid();dirty=true}
  if(!UU.test(s.saleId||'')){var k=s.saleId||s.uid;if(!groupIds.has(k))groupIds.set(k,uid());s.saleId=groupIds.get(k);dirty=true}
  if(!s.pid){var p=find(s.code);if(p){s.pid=p.uid;dirty=true}}
  if(s.total==null){s.total=r2(Number(s.price)*Number(s.qty));dirty=true}
  if(s.cur!=='USD'&&s.cur!=='BOB'){s.cur='BOB';dirty=true}
  if(s.ccur!=='USD'&&s.ccur!=='BOB'){s.ccur='BOB';dirty=true}
  if(dirty){s.createdAt=s.createdAt||s.ts;s.updatedAt=s.updatedAt||s.ts;s._dirty=1;s._rev=(s._rev||0)+1;changedSales.push(s)}
 });
 // Keep the historical timestamp: a newer remote correction still takes precedence.
 if(changed.length||changedSales.length)await raw(changed,changedSales);
 if(!localStorage.getItem(AUDIT_START_KEY))localStorage.setItem(AUDIT_START_KEY,Date.now());
}


var CATEGORY_ALIASES={cargador:'Cargadores',cargadores:'Cargadores',audifono:'Audífonos',audifonos:'Audífonos',auricular:'Audífonos',auriculares:'Audífonos',parlante:'Parlantes',parlantes:'Parlantes',altavoz:'Parlantes',altavoces:'Parlantes',cable:'Cables',cables:'Cables',microfono:'Micrófonos',microfonos:'Micrófonos',accesorio:'Accesorios',accesorios:'Accesorios'};
var formPriceManual=false;
function canonicalCategory(value){
 var s=String(value||'').trim().replace(/\s+/g,' '),key=nrm(s);
 if(!s)return 'Sin categoría';if(CATEGORY_ALIASES[key])return CATEGORY_ALIASES[key];
 var old=items.find(function(p){return nrm(String(p.cat||'').trim().replace(/\s+/g,' '))===key});
 s=old?String(old.cat).trim().replace(/\s+/g,' '):s;
 return s.charAt(0).toUpperCase()+s.slice(1).toLowerCase();
}
function categories(){return Array.from(new Set(items.map(function(p){return canonicalCategory(p.cat)}))).sort(function(a,b){return a.localeCompare(b,'es')})}
function categorySelect(selected){
 var list=categories();if(selected&&list.indexOf(canonicalCategory(selected))<0)list.push(canonicalCategory(selected));list.sort(function(a,b){return a.localeCompare(b,'es')});
 $('fCat').innerHTML='<option value="">Elige una categoría</option>'+list.map(function(c){return '<option value="'+esc(c)+'">'+esc(c)+'</option>'}).join('')+'<option value="__new__">+ Crear categoría</option>';
 $('fCat').value=selected?canonicalCategory(selected):'';$('newCategoryField').hidden=true;$('fCatNew').value='';
}
function selectedCategory(){return canonicalCategory($('fCat').value==='__new__'?$('fCatNew').value:$('fCat').value)}
function flat(s){return nrm(s).replace(/[^a-z0-9]/g,'')}
function productMatches(p,query){var hay=nrm(p.code+' '+(p.name||'')+' '+canonicalCategory(p.cat)+' '+(p.barcode||'')),hayFlat=flat(hay);return nrm(query).trim().split(/\s+/).filter(Boolean).every(function(t){var tf=flat(t);return hay.indexOf(t)>=0||(tf!==''&&hayFlat.indexOf(tf)>=0)})}
/* v19: código automático cuando se deja vacío (p. ej. AUD-007). */
function autoCode(cat){
 var base=flat(cat).toUpperCase(),prefix=(!base||base==='SINCATEGORIA')?'PRD':base.slice(0,3),max=0,re=new RegExp('^'+prefix+'-(\\d+)$');
 items.concat(gone).forEach(function(p){var m=re.exec(up(p.code));if(m)max=Math.max(max,Number(m[1]))});
 var code;do{max++;code=prefix+'-'+String(max).padStart(3,'0')}while(find(code));return code;
}
var LAST_CAT_KEY='pa-last-cat',keepAdding=false;
/* v20: códigos de barras y QR. */
function cleanBarcode(v){return String(v==null?'':v).replace(/[\u0000-\u001f]/g,'').trim().slice(0,128)}
// Un UPC-A puede llegar como EAN-13 con un cero delante (y al revés).
function barcodeForms(v){var u=up(cleanBarcode(v)),list=[u];if(/^0\d{12}$/.test(u))list.push(u.slice(1));if(/^\d{12}$/.test(u))list.push('0'+u);return list}
function findBarcode(v){if(!cleanBarcode(v))return null;var forms=barcodeForms(v);return items.find(function(p){return p.barcode&&forms.indexOf(up(p.barcode))>=0})}
function byScan(v){v=cleanBarcode(v);if(!v)return null;var f=flat(v);return findBarcode(v)||find(v)||(f?items.find(function(p){return (p.barcode&&flat(p.barcode)===f)||flat(p.code)===f}):null)||null}
function saleScan(p,fromKeyboard){
 var line=cart.find(function(l){return l.u===p.uid}),msg,ok=true;
 if(p.stock<1){msg=p.code+' está agotado.';ok=false}
 else if(line&&line.q>=p.stock){msg='No hay más unidades de '+p.code+' (stock: '+p.stock+').';ok=false}
 else{addToCart(p);line=cart.find(function(l){return l.u===p.uid});msg='✓ '+(p.name||p.code)+' · '+(line?line.q:1)+' en el carrito';}
 if(fromKeyboard){$('sq').value='';$('sr').innerHTML='';if(ok)toast(msg);else say('m4',msg);feedback(ok);return}
 feedback(ok);scanNote(msg+(ok?'\nTotal: '+bs(cartTotals().value/100):''),!ok);
}
function inventoryScan(v,fromKeyboard){
 var p=byScan(v);
 if(p){clearInventoryFilters();$('q').value=p.code;tab('I');toast('Encontrado: '+(p.name||p.code)+' · stock '+p.stock);var card=document.querySelector('[data-card="'+p.uid+'"]');if(card){card.scrollIntoView({block:'center',behavior:'smooth'});card.classList.remove('flash');void card.offsetWidth;card.classList.add('flash')}return}
 if(fromKeyboard)return;
 openProduct();$('fBar').value=v;say('m1','Código nuevo: completa los datos para registrarlo.');$('fName').focus();
}
function applyBarcodeToForm(v){
 v=cleanBarcode(v);if(!v)return;var owner=findBarcode(v)||find(v);
 if(owner&&owner.uid!==editId){
  if(!editId){openAdd(owner);say('m1','Este código ya está registrado: «'+(owner.name||owner.code)+'». Suma las unidades nuevas aquí.');return}
  say('m1','⚠ Ese código ya pertenece a «'+(owner.name||owner.code)+'».');return;
 }
 $('fBar').value=v;say('m1','Código leído: '+v);($('fName').value?$('fP'):$('fName')).focus();
}
function lastCategory(){try{return localStorage.getItem(LAST_CAT_KEY)||''}catch(e){return ''}}
function rememberCategory(c){try{localStorage.setItem(LAST_CAT_KEY,c)}catch(e){}}
function clearInventoryFilters(){$('q').value='';$('lowOnly').checked=false;activeCategory=null;shown=PG}
function inventoryRows(){
 var rows=items.filter(function(p){return productMatches(p,$('q').value)&&(activeCategory===null||canonicalCategory(p.cat)===activeCategory)&&(!$('lowOnly').checked||p.stock===0||isLow(p))});
 var sort=$('sortProducts').value;
 return rows.sort(function(a,b){var n=sort==='name'?(a.name||a.code).localeCompare(b.name||b.code,'es'):sort==='code'?a.code.localeCompare(b.code,'es', {numeric:true}):sort==='stock'?a.stock-b.stock:sort==='price'?sellingPrice(a)-sellingPrice(b):(b.createdAt||0)-(a.createdAt||0);return n||a.code.localeCompare(b.code,'es',{numeric:true})});
}
function renderCategoryFilters(){
 categoryOptions=categories();if(activeCategory!==null&&categoryOptions.indexOf(activeCategory)<0)activeCategory=null;
 var old=document.activeElement,focus=old&&old.parentNode===$('categoryFilters')?old.dataset.category:null;
 $('categoryFilters').innerHTML='<button data-category="all" aria-pressed="'+(activeCategory===null)+'">Todos</button>'+categoryOptions.map(function(c,i){return '<button data-category="'+i+'" aria-pressed="'+(activeCategory===c)+'">'+esc(c)+'</button>'}).join('');
 if(focus!=null){var e=$('categoryFilters').querySelector('[data-category="'+focus+'"]');if(e)e.focus({preventScroll:true})}
}
function render(){
 var units=0,cost=0,profit=0;items.forEach(function(p){units+=p.stock;cost+=cents(p.price)*p.stock;profit+=(cents(sellingPrice(p))-cents(p.price))*p.stock});
 $('s1').textContent=fmt(items.length);$('s2').textContent=fmt(units);$('s3').textContent=bs(cost/100);$('s4').textContent=bs(profit/100);$('s4').className=profit<0?'loss':'';
 renderCategoryFilters();var rows=inventoryRows();$('inventoryCount').textContent=rows.length+' '+(rows.length===1?'producto':'productos')+(rows.length!==items.length?' de '+items.length:'');
 $('list').innerHTML=rows.length?rows.slice(0,shown).map(function(p){
  var alert=p.stock===0?'empty':isLow(p)?'low':'',stock=p.stock===0?'Agotado':p.stock+' '+(p.stock===1?'unidad':'unidades');
  return '<article class="it" data-card="'+p.uid+'"><div class="product-top"><div class="product-identity"><b class="cd">'+esc(p.code)+'</b>'+(p.name?'<span class="product-name">'+esc(p.name)+'</span>':'')+'<span class="product-category">'+esc(canonicalCategory(p.cat))+'</span>'+(p.barcode?'<span class="product-barcode">'+icon('scan')+esc(p.barcode)+'</span>':'')+'</div><span class="stock-badge '+alert+'">'+(alert?'<i aria-hidden="true"></i>':'')+stock+'</span></div><div class="product-prices"><span>Compra <b>'+bs(p.price)+'</b></span><span>Venta <b>'+bs(sellingPrice(p))+'</b></span></div><div class="bt"><button class="g" data-a="h" data-u="'+p.uid+'" aria-label="Historial de '+esc(p.code)+'">'+icon('history')+'<span>Historial</span></button><button class="g" data-a="e" data-u="'+p.uid+'" aria-label="Editar '+esc(p.code)+'">'+icon('edit')+'<span>Editar</span></button></div></article>';
 }).join(''):items.length?'<div class="empty-state">'+icon('search')+'<strong>Sin coincidencias</strong><p>Prueba otro texto o cambia los filtros.</p><button class="g" data-a="clear">Limpiar filtros</button></div>':'<div class="empty-state">'+icon('box')+'<strong>Agrega tu primer producto</strong><p>Tu inventario aparecerá aquí.</p><button data-a="new">'+icon('plus')+'Agregar producto</button></div>';
 $('more').style.display=rows.length>shown?'flex':'none';renderDash();renderArchived();info();
}
function updatePriceSuggestion(){
 var cost=num($('fP').value),suggestion=validMoney(cost)?r2(cost*PRICE_FACTOR):null;
 if(!formPriceManual)$('fSale').value=suggestion==null?'':String(suggestion);
 $('priceSuggestion').textContent=suggestion==null?'Completa el costo para obtener una sugerencia.':'Sugerido: '+bs(suggestion);
 var sale=num($('fSale').value);$('priceGain').textContent=validMoney(cost)&&validMoney(sale)?'Ganancia estimada por unidad: '+bs(r2(sale-cost)):'';
 $('priceGain').className='mu '+(validMoney(sale)&&sale<cost?'loss':'');
}
function clr(){editId=null;addU=null;formPriceManual=false;categorySelect();['fC','fBar','fName','fP','fSale','fS','fCatNew','fq'].forEach(function(id){$(id).value=''});$('fMin').value='3';$('fs').innerHTML='';$('fa').style.display='none';$('fx').style.display='none';$('editTools').hidden=true;opened=null;$('fb').textContent='Guardar producto';$('productTitle').textContent='Agregar producto';say('m1','');updatePriceSuggestion()}
var opened=null;
function openProduct(p){
 clr();$('fbAgain').style.display=p?'none':'flex';if(!p&&lastCategory()&&categories().indexOf(lastCategory())>=0)categorySelect(lastCategory());if(p){editId=p.uid;categorySelect(p.cat);$('fC').value=p.code;$('fBar').value=p.barcode||'';$('fName').value=p.name||'';$('fP').value=String(p.price);$('fS').value=String(p.stock);$('fMin').value=String(minStock(p));formPriceManual=p.salePrice!=null;$('fSale').value=String(sellingPrice(p));$('productTitle').textContent='Editar producto';$('fb').textContent='Guardar cambios';$('fx').style.display='flex';updatePriceSuggestion()}
 $('editTools').hidden=!p;opened=p?snapshotOf(p):null;
 openDialog('productDialog');if(p)$('closeProduct').focus();else $('fC').focus();
}
async function persist(products,message,meta,undo){
 if(productSaving)return;productSaving=true;$('fb').disabled=true;$('fbAgain').disabled=true;$('fab').disabled=true;
 var again=keepAdding;keepAdding=false;
 try{await tx(products,[],null,meta);productSaving=false;
  if(meta&&meta.type==='alta'){clearInventoryFilters();rememberCategory(products[0].cat)}
  if(again){var cat=products[0].cat;clr();categorySelect(cat);render();say('m1',message+' Puedes registrar el siguiente.');$('fC').focus()}
  else{closeDialog('productDialog');clr();render();toast(message)}
   if(undo)showUndo(message,undo);
 }catch(e){await reload();say('m1','No se pudo guardar. Los datos anteriores se conservaron.')}finally{productSaving=false;$('fb').disabled=false;$('fbAgain').disabled=false;$('fab').disabled=false}
}
async function save(){
 if(productSaving)return;
 var code=up($('fC').value),barcode=cleanBarcode($('fBar').value),name=$('fName').value.trim(),cat=selectedCategory(),price=num($('fP').value),sale=num($('fSale').value),stock=quantity($('fS').value||'0'),threshold=quantity($('fMin').value);
 if($('fCat').value==='__new__'&&!$('fCatNew').value.trim()){say('m1','Escribe el nombre de la nueva categoría.');$('fCatNew').focus();return}
 if(!code&&!editId){if(!name){say('m1','Escribe el nombre o un código.');$('fName').focus();return}code=autoCode(cat)}
 if(!code){say('m1','Escribe el código.');$('fC').focus();return}
 if(!validMoney(price)||!validMoney(sale)){say('m1','Escribe precios válidos, con un máximo de dos decimales.');return}
 if(!Number.isInteger(stock)||!Number.isInteger(threshold)){say('m1','Stock y límite deben ser números enteros de cero en adelante.');return}
 var existing=find(code),p=editId&&byU(editId),barOwner=barcode?findBarcode(barcode):null;
 if(barOwner&&barOwner!==p){keepAdding=false;say('m1','⚠ NO SE GUARDÓ: el código de barras '+barcode+' ya es de «'+(barOwner.name||barOwner.code)+'» ('+barOwner.code+').\nSi es el mismo producto, súmale stock desde el inventario.');$('fBar').focus();return}
 if(editId&&!p){say('m1','Este producto ya no está disponible. Cierra y vuelve al inventario.');return}
 if(existing&&existing!==p){keepAdding=false;openAdd(existing);say('m1','⚠ NO SE GUARDÓ: el código '+code+' ya es de «'+(existing.name||canonicalCategory(existing.cat))+'».\nSuma stock aquí, cambia el código o déjalo vacío para crear uno automático.');return}
 var values={code:code,barcode:barcode,name:name,cat:cat,price:price,salePrice:formPriceManual?sale:null,minStock:threshold,stock:stock};
 var now=Date.now(),fresh=!p;
 if(fresh){
  p=Object.assign({uid:uid(),createdAt:now,cur:'BOB',updatedAt:now},values);items.push(p);
  var newId=p.uid;
  persist([p],'Producto agregado.',{type:'alta',note:'Registro inicial'},async function(){var q=byU(newId);if(!q)return false;await setArchived(q,true)});return;
 }
 // Solo cuenta lo que la persona cambió; lo demás conserva el valor actual (p. ej. una venta de otro equipo).
 var before=snapshotOf(p),after=Object.assign({},before);
 Object.keys(values).forEach(function(k){if(!opened||values[k]!==opened[k])after[k]=values[k]});
 var rows=diffRows(before,after);
 if(!rows.length){closeDialog('productDialog');clr();toast('No había cambios.');return}
 var id=p.uid,seen=JSON.stringify(before),keep=keepAdding;
 if(!(await ask({title:'Confirma los cambios',html:diffHtml((p.name||p.code)+' · '+p.code,rows),yes:'Confirmar'})))return;
 p=byU(id);
 if(!p||JSON.stringify(snapshotOf(p))!==seen){say('m1','El producto cambió mientras confirmabas. Cierra y vuelve a abrirlo.');return}
 Object.assign(p,after,{cur:'BOB',updatedAt:stamp(p.updatedAt)});keepAdding=keep;
 persist([p],'Producto actualizado.',{note:'Edición de producto'},undoEdit(id,before,after));
}
function ncode(s){return up(s).replace(/[^A-Z0-9]/g,'')}
function fsug(){var q=ncode($('fC').value);if(!q||editId||addU){$('fs').innerHTML='';return}var list=items.filter(function(p){return ncode(p.code).indexOf(q)>=0}).slice(0,5);$('fs').innerHTML=list.length?'<p class="mu">Códigos existentes. Toca uno para reponer:</p>'+list.map(function(p){return '<button class="rs" data-u="'+p.uid+'"><b>'+esc(p.code)+'</b> · '+esc(p.name||canonicalCategory(p.cat))+'<span class="mu">Stock: '+p.stock+' · Compra: '+bs(p.price)+'</span></button>'}).join(''):''}
function openAdd(p){addU=p.uid;$('fs').innerHTML='';$('fat').innerHTML='<b>'+esc(p.code)+'</b><br><span class="mu">Stock actual: '+p.stock+'</span>';$('fa').style.display='block';$('fq').value='';$('fq').focus()}
function closeAdd(){addU=null;$('fa').style.display='none';$('fq').value=''}
async function doAdd(){
 if(productSaving)return;var p=byU(addU),n=quantity($('fq').value);
 if(!p||!(n>0)||p.stock+n>MAX_STOCK){say('m1','Escribe una cantidad entera válida mayor que cero.');return}
 var id=p.uid,before=snapshotOf(p),after=Object.assign({},before,{stock:p.stock+n});
 if(!(await ask({title:'Confirma la entrada',html:diffHtml(p.code+' · entran '+n+' unidades',diffRows(before,after)),yes:'Confirmar'})))return;
 p=byU(id);if(!p)return;before=snapshotOf(p);p.stock+=n;p.updatedAt=stamp(p.updatedAt);
 persist([p],p.code+': stock actualizado a '+p.stock+'.',{type:'entrada',note:'Reposición de stock'},undoEdit(id,before,snapshotOf(p)));
}
function sres(){
 var query=$('sq').value.trim();if(!query){$('sr').innerHTML='';return}
 var found=items.filter(function(p){return productMatches(p,query)}).sort(function(a,b){return (nrm(a.code).startsWith(nrm(query))?0:1)-(nrm(b.code).startsWith(nrm(query))?0:1)||a.code.localeCompare(b.code,'es')}).slice(0,10);
 $('sr').innerHTML=found.length?found.map(function(p){return '<button class="rs" data-u="'+p.uid+'"'+(p.stock<1?' disabled':'')+'><b>'+esc(p.code)+'</b> · '+esc(p.name||canonicalCategory(p.cat))+'<span class="mu">'+(p.stock?'Stock: '+p.stock:'Agotado')+' · Venta sugerida: '+bs(sellingPrice(p))+'</span></button>'}).join(''):'<p class="mu">No hay coincidencias.</p>';
}
function addToCart(p){
 if(!p||p.stock<1)return;
 var line=cart.find(function(l){return l.u===p.uid});
 if(line){if(line.q>=p.stock){say('m4','No hay más unidades disponibles de '+p.code+'.');return}line.q++;if(line.autoPrice)line.pr=String(r2(sellingPrice(p)*line.q))}
 else cart.push({u:p.uid,q:1,pr:String(sellingPrice(p)),autoPrice:true});
 $('sq').value='';$('sr').innerHTML='';rcart();
}
/* v19: botones de venta rápida con los 6 productos más vendidos (últimos 30 días; si no hay, todo el historial). */
function quickProducts(){
 function top(since){var t=new Map();sales.forEach(function(s){if(s.deleted||s.ts<since)return;var p=(s.pid&&byU(s.pid))||find(s.code);if(!p||p.stock<1)return;t.set(p.uid,(t.get(p.uid)||0)+s.qty)});return Array.from(t).sort(function(a,b){return b[1]-a[1]}).slice(0,6).map(function(x){return byU(x[0])})}
 var list=top(Date.now()-30*864e5);return list.length?list:top(0);
}
function renderQuick(){
 var list=quickProducts();$('quickSale').hidden=!list.length;
 $('quickSaleList').innerHTML=list.map(function(p){var inCart=cart.find(function(l){return l.u===p.uid});return '<button data-u="'+p.uid+'"'+(inCart&&inCart.q>=p.stock?' disabled':'')+'>'+icon('plus')+esc(p.name||p.code)+'</button>'}).join('');
}
function rcart(){
 renderQuick();
 $('cart').innerHTML=cart.length?cart.map(function(l){var p=byU(l.u);
  if(!p)return '<div class="cl"><b>Producto no disponible</b><button class="g x" data-a="r" data-u="'+l.u+'">Quitar</button></div>';
  return '<div class="cl"><div class="cart-heading"><div><b class="cd">'+esc(p.code)+'</b><div class="cart-detail">'+esc(p.name||canonicalCategory(p.cat))+'</div><div class="cart-detail">Disponible: '+p.stock+' · Compra: '+bs(p.price)+'</div></div><button class="icon-button x" data-a="r" data-u="'+l.u+'" aria-label="Quitar '+esc(p.code)+'">'+icon('x')+'</button></div>'+(l.edit?'<div class="sale-controls"><div class="quantity-field"><span class="field-label">Cantidad</span><div class="qt" role="group" aria-label="Cantidad de '+esc(p.code)+'"><button class="g" data-a="m" data-u="'+l.u+'"'+(l.q<=1?' disabled':'')+' aria-label="Menos unidades de '+esc(p.code)+'">−</button><b>'+l.q+'</b><button class="g" data-a="p" data-u="'+l.u+'"'+(l.q>=p.stock?' disabled':'')+' aria-label="Más unidades de '+esc(p.code)+'">+</button></div></div><div class="price-field"><label class="field-label" for="price-'+l.u+'">Total por '+l.q+' '+(l.q===1?'unidad':'unidades')+' (Bs)</label><input id="price-'+l.u+'" class="pi" inputmode="decimal" placeholder="Total cobrado" value="'+esc(l.pr)+'" data-u="'+l.u+'"></div></div><div class="line-suggestion"><span>Sugerido: '+bs(r2(sellingPrice(p)*l.q))+'</span><button class="text-button" data-a="suggest" data-u="'+l.u+'">Usar sugerido</button></div><button class="full line-done" data-a="done" data-u="'+l.u+'">Listo</button>':'<div class="line-locked"><div><span>'+l.q+' '+(l.q===1?'unidad':'unidades')+'</span><b>'+(validMoney(num(l.pr))?bs(num(l.pr)):'importe no válido')+'</b></div><button class="g" data-a="edit" data-u="'+l.u+'" aria-label="Editar cantidad e importe de '+esc(p.code)+'">'+icon('edit')+'Editar</button></div>')+'<div class="line-breakdown" id="t'+l.u+'"></div></div>';
 }).join(''):'<div class="empty-state sales-empty">'+icon('cart')+'<strong>Tu venta empieza aquí</strong><p>Busca productos y añádelos al carrito.</p></div>';
 calc();
}
function cartTotals(){var value=0,cost=0,valid=cart.length>0;cart.forEach(function(l){var p=byU(l.u),amount=num(l.pr);if(!p||!Number.isInteger(l.q)||l.q<1||l.q>p.stock||!validMoney(amount)){valid=false;return}value+=cents(amount);cost+=cents(p.price)*l.q});if(!Number.isSafeInteger(value)||!Number.isSafeInteger(cost))valid=false;return {value:value,cost:cost,valid:valid}}
function summaryMarkup(v,c){return '<div class="sum-main"><span>Total a cobrar</span><b>'+bs(v)+'</b></div><div class="sum-details"><span>Costo: '+bs(c)+'</span><span class="'+(v-c<0?'loss':'profit')+'">'+(v-c<0?'Pérdida: ':'Ganancia: ')+bs(r2(v-c))+'</span></div>'}
function calc(){
 var totals=cartTotals();cart.forEach(function(l){var p=byU(l.u),e=$('t'+l.u),amount=num(l.pr);if(!e)return;e.className='line-breakdown';if(!p||l.q>p.stock){e.textContent='Revisa la cantidad: cambió el stock disponible.';e.className+=' loss';return}if(!validMoney(amount)){e.textContent='Escribe un importe válido de cero en adelante.';return}var gain=cents(amount)-cents(p.price)*l.q;e.textContent=(gain<0?'Pérdida: ':'Ganancia: ')+bs(gain/100)+(l.autoPrice?'':' · Total editado; revísalo si cambias la cantidad.');if(gain<0)e.className+=' loss'});
 $('sum').innerHTML=cart.length?summaryMarkup(totals.value/100,totals.cost/100):'';
 $('cf').disabled=!totals.valid||saleSaving;$('cf').classList.toggle('sale-ready',totals.valid&&!saleSaving);
 $('saleHelp').textContent=!cart.length?'Agrega productos para continuar.':totals.valid?'Puedes cambiar los importes antes de confirmar.':'Revisa los importes y las cantidades marcadas.';
}
function saleSnapshot(){return JSON.stringify(cart.map(function(l){var p=byU(l.u);return [l.u,l.q,l.pr,p?p.price:null,p?p.stock:null]}))}
function saleWarning(p,l){var w=bigChange(r2(sellingPrice(p)*l.q),num(l.pr),'precio');return w?'<p class="warn-box warn-title">⚠ El importe '+esc(w)+' respecto al sugerido ('+bs(r2(sellingPrice(p)*l.q))+').</p>':''}
function reviewSale(){
 calc();if($('cf').disabled)return;var totals=cartTotals();
 $('saleReview').innerHTML='<div class="review-lines">'+cart.map(function(l){var p=byU(l.u);return '<div class="review-line"><div class="r1"><b>'+esc(p.code)+'</b><b>'+bs(num(l.pr))+'</b></div><p class="mu">'+l.q+' '+(l.q===1?'unidad':'unidades')+' · '+esc(p.name||canonicalCategory(p.cat))+'</p>'+saleWarning(p,l)+'</div>'}).join('')+'</div><div class="sum">'+summaryMarkup(totals.value/100,totals.cost/100)+'</div>';
 $('saleFeedback').textContent='';$('confirmSale').disabled=false;$('confirmSale').textContent='Confirmar venta';reviewedSale=saleSnapshot();openDialog('saleDialog');
}
async function commitSale(){
 if(saleSaving)return;
 var totals=cartTotals();if(!totals.valid){say('saleFeedback','Revisa las cantidades y los importes antes de confirmar.');return}
 if(reviewedSale!==saleSnapshot()){reviewSale();say('saleFeedback','El inventario cambió. Revisa los datos actualizados.');return}
 var now=Date.now(),saleId=uid(),lines=[],products=[];
 cart.forEach(function(l){var p=byU(l.u),amount=num(l.pr);lines.push({uid:uid(),saleId:saleId,pid:p.uid,code:p.code,name:p.name||'',cat:canonicalCategory(p.cat),qty:l.q,total:amount,price:r2(amount/l.q),cost:p.price,cur:'BOB',ccur:'BOB',ts:now,createdAt:now,updatedAt:now});p.stock-=l.q;p.updatedAt=stamp(p.updatedAt);products.push(p)});
 saleSaving=true;$('confirmSale').disabled=true;$('confirmSale').textContent='Guardando…';calc();
 try{await tx(products,lines,null,{type:'venta',ref:saleId,note:'Venta registrada'});sales=sales.concat(lines);cart=[];saleSaving=false;closeDialog('saleDialog');render();renderS();rcart();showUndo('Venta registrada: '+bs(totals.value/100),function(){return cancelSale(saleId,true)})}
 catch(e){saleSaving=false;await reload();say('saleFeedback','No se registró la venta. Revisa los datos e inténtalo de nuevo.')}
 finally{saleSaving=false;$('confirmSale').disabled=false;$('confirmSale').textContent='Confirmar venta';calc()}
}
function inR(ts){
 var end=Date.now();
 if(rg==='a')return true;
 if(rg==='d')return ts>=startOfDay()&&ts<=end;
 if(rg==='w')return ts>=startOfDay(6)&&ts<=end;
 if(rg==='r'){var from=$('hFrom').value,to=$('hTo').value;return (!from||ts>=new Date(from+'T00:00:00').getTime())&&(!to||ts<=new Date(to+'T23:59:59.999').getTime())}
 var now=new Date();return ts>=new Date(now.getFullYear(),now.getMonth(),1).getTime()&&ts<=end;
}
function saleMatches(g){var q=$('hQ').value.trim();return !q||g.l.some(function(s){var p=(s.pid&&byU(s.pid))||null;return productMatches({code:s.code,name:s.name||(p&&p.name)||'',cat:s.cat,barcode:p?p.barcode:''},q)})}
function groups(){var map=new Map();sales.filter(function(s){return !s.deleted&&inR(s.ts)}).forEach(function(s){var key=s.saleId||s.uid;var g=map.get(key);if(!g){g={k:key,ts:s.ts,l:[]};map.set(key,g)}g.l.push(s)});return Array.from(map.values()).sort(function(a,b){return b.ts-a.ts})}
function renderS(){
 var groupsInRange=groups().filter(saleMatches),v=0,c=0;groupsInRange.forEach(function(g){g.l.forEach(function(s){v+=saleCents(s);c+=saleCostCents(s)})});
 $('ss').innerHTML=[[v,'Vendido'],[c,'Costo'],[v-c,'Ganancia']].map(function(pair){return '<div class="st"><b class="'+(pair[0]<0?'loss':'')+'">'+bs(pair[0]/100)+'</b><span>'+pair[1]+'</span></div>'}).join('');
 $('sc').textContent=({d:'Hoy',w:'Últimos 7 días',m:'Este mes',a:'Todo el historial',r:'Fechas elegidas'})[rg]+': '+groupsInRange.length+' '+(groupsInRange.length===1?'venta':'ventas');
 $('sl').innerHTML=groupsInRange.length?groupsInRange.slice(0,sSh).map(function(g){var total=0,cost=0;g.l.forEach(function(s){total+=saleCents(s);cost+=saleCostCents(s)});return '<article class="sg"><div class="mu">'+dateText(g.ts)+'</div>'+g.l.map(function(s){return '<div class="r2"><b>'+esc(s.code)+'</b><span>'+s.qty+' uds · '+bs(saleCents(s)/100)+'</span></div>'}).join('')+'<div class="r2"><span class="sale-totals">Total: <b>'+bs(total/100)+'</b> · <span class="'+(total-cost<0?'loss':'profit')+'">'+(total-cost<0?'Pérdida: ':'Ganancia: ')+bs((total-cost)/100)+'</span></span><button class="g x" data-k="'+esc(g.k)+'">Anular</button></div></article>'}).join(''):'<div class="compact-empty">Todavía no hay ventas en este periodo.</div>';
 $('sm').style.display=groupsInRange.length>sSh?'flex':'none';renderReports();renderDash();info();
}
var cancelling=false;
async function cancelSale(key,silent){
 if(cancelling)return false;
 var findGroup=function(){return saleGroups(sales.filter(function(s){return !s.deleted})).find(function(g){return g.k===key})},group=findGroup();if(!group)return false;
 function target(s){return (s.pid&&byU(s.pid))||find(s.code)||gone.find(function(p){return s.pid?p.uid===s.pid:up(p.code)===up(s.code)})}
 var missing=group.l.find(function(s){return !target(s)});
 if(missing){say('m4','No se encontró '+missing.code+'. Restaura el producto desde una copia para devolver sus unidades.');return false}
 if(!silent){
  var archived=group.l.some(function(s){return target(s).deleted});
  var html='<ul class="plain">'+group.l.map(function(s){var p=target(s);return '<li>'+esc(s.code)+': vuelven '+s.qty+' uds (stock '+(p.deleted?0:p.stock)+' → '+((p.deleted?0:p.stock)+s.qty)+') · '+bs(saleCents(s)/100)+'</li>'}).join('')+'</ul>'+(archived?'<p class="mu">Los productos archivados volverán al inventario con las unidades de esta venta.</p>':'');
  if(!(await ask({title:'¿Anular esta venta?',html:html,yes:'Sí, anular',no:'No anular'})))return false;
  group=findGroup();if(!group)return false;
 }
 var returns=new Map(),restores=[],previous=new Map();
 group.l.forEach(function(s){var p=target(s);returns.set(p,(returns.get(p)||0)+s.qty);if(p.deleted&&restores.indexOf(p)<0)restores.push(p)});
 if(Array.from(returns).some(function(pair){return (pair[0].deleted?0:pair[0].stock)+pair[1]>MAX_STOCK})){say('m4','La cantidad supera el límite de stock. Revisa el inventario.');return false}
 var products=[];returns.forEach(function(qty,p){previous.set(p.uid,{stock:p.stock,deleted:p.deleted,qty:qty});if(p.deleted){p.stock=0;p.deleted=false}p.stock+=qty;p.updatedAt=stamp(p.updatedAt);products.push(p)});
 group.l.forEach(function(s){s.deleted=true;s.updatedAt=stamp(s.updatedAt)});
 var lines=group.l;cancelling=true;
 try{await tx(products,lines,null,{type:'anulacion',ref:key,note:'Anulación de venta'});sales=sales.filter(function(s){return !s.deleted});goneS=goneS.concat(lines);restores.forEach(function(p){items.push(p)});gone=gone.filter(function(p){return p.deleted});render();renderS();rcart();
  if(!silent)showUndo('Venta anulada y stock repuesto',function(){return reapplySale(lines,previous)});
  return true;
 }catch(e){await reload();say('m4','No se pudo anular la venta.');return false}finally{cancelling=false}
}
async function reapplySale(lines,previous){
 var products=[];
 for(var entry of previous){var p=byU(entry[0]),old=entry[1];if(!p||p.stock<old.qty){toast('No se puede deshacer: ya no hay stock suficiente.');return false}products.push([p,old])}
 var archived=[];
 products=products.map(function(pair){var p=pair[0],old=pair[1];p.stock-=old.qty;if(old.deleted){p.deleted=true;if(old.stock>p.stock)archived.push([p,old.stock])}p.updatedAt=stamp(p.updatedAt);return p});
 lines.forEach(function(s){s.deleted=false;s.updatedAt=stamp(s.updatedAt)});
 await tx(products,lines,null,{type:'venta',ref:lines[0].saleId,note:'Anulación deshecha'});
 // El stock que tenía un producto archivado viaja como ajuste aparte: una venta solo mueve sus unidades.
 if(archived.length)await tx(archived.map(function(pair){pair[0].stock=pair[1];pair[0].updatedAt=stamp(pair[0].updatedAt);return pair[0]}),[],null,{note:'Stock del producto archivado'});
 await reload();
}


function dayKey(ts){var d=new Date(ts);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function dailyProfits(days){
 var map=new Map(),today=new Date();today.setHours(0,0,0,0);
 for(var i=days-1;i>=0;i--){var d=new Date(today);d.setDate(d.getDate()-i);map.set(dayKey(d),{key:dayKey(d),ts:d.getTime(),value:0,count:0})}
 sales.filter(function(s){return !s.deleted}).forEach(function(s){var row=map.get(dayKey(s.ts));if(row){row.value+=saleCents(s)-saleCostCents(s);row.count++}});return Array.from(map.values());
}
function ranking(){var totals=new Map();sales.filter(function(s){return !s.deleted&&inR(s.ts)}).forEach(function(s){var k=s.pid||up(s.code),r=totals.get(k);if(!r){var p=(s.pid&&byU(s.pid))||find(s.code);r={key:k,code:p?p.code:s.code,name:p&&p.name?p.name:s.name||s.cat||'',qty:0,value:0};totals.set(k,r)}r.qty+=s.qty;r.value+=saleCents(s)});return Array.from(totals.values()).sort(function(a,b){return b.qty-a.qty||b.value-a.value||a.code.localeCompare(b.code)})}
function slowProducts(){var since=Date.now()-30*864e5,seen=new Set();sales.filter(function(s){return !s.deleted&&s.ts>=since}).forEach(function(s){if(s.pid)seen.add(s.pid);else seen.add('code:'+up(s.code))});return items.filter(function(p){return p.stock>0&&Number(p.createdAt)>0&&p.createdAt<=since&&!seen.has(p.uid)&&!seen.has('code:'+up(p.code))}).sort(function(a,b){return (b.stock*b.price)-(a.stock*a.price)})}
var allSlow=false;
function renderReports(){
 var top=ranking();$('bestSellers').innerHTML=top.length?top.slice(0,5).map(function(p,i){return '<div class="report-row"><span class="rank">'+(i+1)+'</span><div><b>'+esc(p.code)+'</b><span class="mu">'+esc(p.name)+'</span></div><strong>'+p.qty+' uds</strong></div>'}).join(''):'<p class="compact-empty">No hay ventas en el periodo elegido.</p>';
 $('rankingPeriod').textContent=({d:'Hoy',w:'Últimos 7 días',m:'Este mes',a:'Todo el historial',r:'Fechas elegidas'})[rg];
 var slow=slowProducts();$('slowCount').textContent=slow.length+' '+(slow.length===1?'producto':'productos');
 $('slowProducts').innerHTML=slow.length?slow.slice(0,allSlow?slow.length:5).map(function(p){return '<div class="report-row"><div><b>'+esc(p.code)+'</b><span class="mu">'+esc(p.name||canonicalCategory(p.cat))+'</span></div><strong>'+p.stock+' uds</strong></div>'}).join(''):'<p class="compact-empty">No se detectaron productos con stock y sin ventas registradas en 30 días.</p>';
 $('moreSlow').hidden=slow.length<=5;$('moreSlow').textContent=allSlow?'Ver menos':'Ver todos ('+slow.length+')';
 var rows=dailyProfits(Number($('chartDays').value)||14),total=rows.reduce(function(n,r){return n+r.value},0);$('chartTotal').textContent=bs(total/100);$('chartTotal').className=total<0?'loss':'profit';
 var max=Math.max(0,...rows.map(function(r){return r.value})),min=Math.min(0,...rows.map(function(r){return r.value}));if(max===min)max=min+100;
 var left=20,topY=20,width=320,height=112,zero=topY+max/(max-min)*height,step=width/rows.length;
 var bars=rows.map(function(r,i){var y=topY+(max-r.value)/(max-min)*height,h=Math.abs(zero-y),label=new Date(r.ts).toLocaleDateString('es-BO',{day:'2-digit',month:'short'});return '<rect x="'+(left+i*step+2).toFixed(2)+'" y="'+Math.min(zero,y).toFixed(2)+'" width="'+Math.max(3,step-4).toFixed(2)+'" height="'+(r.value?Math.max(h,1):1).toFixed(2)+'" rx="2" style="fill:var('+(r.value<0?'--bad':r.value>0?'--ok':'--ln')+')"><title>'+esc(label+': '+bs(r.value/100))+'</title></rect>'}).join('');
 var indices=[0,Math.floor((rows.length-1)/2),rows.length-1],labels=indices.map(function(i){return '<text x="'+(left+(i+.5)*step).toFixed(2)+'" y="157" text-anchor="middle" style="fill:var(--mu)" font-size="10">'+new Date(rows[i].ts).toLocaleDateString('es-BO',{day:'2-digit',month:'2-digit'})+'</text>'}).join('');
 $('profitChart').innerHTML='<svg viewBox="0 0 360 172" role="img" aria-labelledby="profitTitle profitDesc"><title id="profitTitle">Ganancia diaria en bolivianos</title><desc id="profitDesc">Últimos '+rows.length+' días. Verde: ganancia. Rojo: pérdida. Los valores están disponibles en la tabla inferior.</desc><line x1="16" x2="344" y1="'+zero.toFixed(2)+'" y2="'+zero.toFixed(2)+'" style="stroke:var(--mu)" stroke-width="1"/><text x="4" y="'+Math.max(12,zero-4).toFixed(2)+'" style="fill:var(--mu)" font-size="10">0</text>'+bars+labels+'</svg>';
 $('profitTable').innerHTML='<thead><tr><th scope="col">Día</th><th scope="col">Ganancia (Bs)</th></tr></thead><tbody>'+rows.map(function(r){return '<tr><td>'+new Date(r.ts).toLocaleDateString('es-BO')+'</td><td>'+bs(r.value/100)+'</td></tr>'}).join('')+'</tbody>';
}
var MOVE_NAMES={alta:'Alta de producto',entrada:'Entrada de stock',ajuste:'Ajuste de stock',venta:'Venta',anulacion:'Anulación',eliminacion:'Producto archivado',reactivacion:'Producto restaurado',edicion:'Datos editados',importacion:'Importación',restauracion:'Restauración'};
function auditRows(){
 var result=moves.slice(),represented=new Set(moves.filter(function(m){return m.type==='venta'&&m.ref}).map(function(m){return m.ref+'|'+(m.pid||m.code)}));
 sales.filter(function(s){return !s.deleted}).forEach(function(s){var ref=s.saleId||s.uid;if(!represented.has(ref+'|'+(s.pid||s.code)))result.push({uid:'legacy-'+s.uid,pid:s.pid,code:s.code,name:s.name||'',cat:s.cat,type:'venta',qty:-s.qty,before:null,after:null,ts:s.ts,note:'Venta anterior: sin detalle de stock.',legacy:true})});
 var query=$('movementQuery').value,kind=$('movementType').value;
 return result.filter(function(m){return (!movementProduct||m.pid===movementProduct.uid||(!m.pid&&up(m.code)===up(movementProduct.code)))&&(!kind||m.type===kind)&&productMatches(m,query)}).sort(function(a,b){return b.ts-a.ts||a.uid.localeCompare(b.uid)});
}
function openMovements(p){movementProduct=p?{uid:p.uid,code:p.code}:null;movementShown=MOVEMENT_PAGE;$('movementQuery').value='';$('movementType').value='';$('movementTitle').textContent=p?'Movimientos · '+p.code:'Movimientos';closeDialog('toolsDialog');renderMovements();openDialog('movementDialog')}
function renderMovements(){
 var rows=auditRows();$('movementCount').textContent=rows.length+' '+(rows.length===1?'movimiento':'movimientos');
 $('movementList').innerHTML=rows.length?rows.slice(0,movementShown).map(function(m){return '<article class="movement-row"><div class="r1"><b>'+esc(m.code)+'</b><span class="movement-delta '+(m.qty>0?'profit':m.qty<0?'loss':'')+'">'+(m.qty>0?'+':'')+m.qty+' uds</span></div><p>'+esc(MOVE_NAMES[m.type]||m.type)+(m.legacy?' · anterior':'')+'</p><div class="mu">'+dateText(m.ts)+(m.before==null?'':' · Stock '+m.before+' → '+m.after)+'</div>'+(m.note?'<div class="mu">'+esc(m.note)+'</div>':'')+changesHtml(m)+(m.device?'<div class="mu">Desde: '+esc(m.device)+'</div>':'')+'</article>'}).join(''):'<p class="compact-empty">No hay movimientos para este filtro.</p>';
 $('moreMovements').hidden=rows.length<=movementShown;
}


function dataCounts(){return {products:items.length,units:items.reduce(function(n,p){return n+p.stock},0),sales:new Set(sales.map(function(s){return s.saleId||s.uid})).size,lines:sales.length,moves:moves.length}}
function info(){
 if(!$('cloudStatus'))return;
 $('cloudStatus').textContent=cloudDescription();$('cloudStatus').className=stt.err?'backup-state low':'backup-state';
 var now=dataCounts(),snapshot=stt.snapshot;
 $('cloudCounts').textContent=snapshot?'Último respaldo completo: '+dateText(snapshot.t)+' · '+snapshot.products+' productos · '+snapshot.sales+' ventas · '+(snapshot.moves||0)+' movimientos.':'Aún no se confirmó un respaldo completo de esta versión.';
 $('localCounts').textContent='En este dispositivo: '+now.products+' productos · '+now.units+' unidades · '+now.sales+' ventas.';
 var t=Number(localStorage.getItem('inv-bk'))||0,n=(localStorage.getItem('inv-bkn')||'0|0').split('|');
 $('bkinfo').textContent=t?'Último archivo generado: '+dateText(t)+' · '+n[0]+' productos · '+n[1]+' ventas.':'Todavía no generaste una copia manual.';
 $('pers').textContent='La copia descargada es independiente del respaldo automático en la nube.';
}
function cleanForBackup(row){var r=copy(row);delete r.id;delete r._dirty;delete r._rev;return r}
function pack(){return JSON.stringify({app:'punto-audio',v:5,schema:18,fecha:new Date().toISOString(),auditSince:Number(localStorage.getItem(AUDIT_START_KEY))||null,items:items.concat(gone).map(cleanForBackup),sales:sales.concat(goneS).map(cleanForBackup),movements:moves.map(cleanForBackup)})}
function bkName(){return 'punto-audio-'+dayKey(Date.now())+'.json'}
function dl(name,text,type){var a=document.createElement('a'),url=URL.createObjectURL(new Blob([text],{type:type}));a.href=url;a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(url);a.remove()},1000)}
function bkDone(){var counts=dataCounts();localStorage.setItem('inv-bk',Date.now());localStorage.setItem('inv-bkn',counts.products+'|'+counts.sales);info()}
function downloadBackup(){try{dl(bkName(),pack(),'application/json');bkDone();say('m3','Copia generada. Revisa la descarga en tu dispositivo.')}catch(e){say('m3','No se pudo generar la copia. Inténtalo de nuevo.')}}
async function shareBackup(){var file=new File([pack()],bkName(),{type:'application/json'});if(navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'Respaldo Punto Audio'});bkDone();say('m3','Copia compartida.')}catch(e){if(e.name!=='AbortError')say('m3','No se pudo compartir. Usa Descargar copia.')}}else say('m3','Descarga la copia y adjúntala en WhatsApp o Drive.')}
function csvValue(v){if(typeof v==='number')return String(v);var s=String(v==null?'':v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
function csvText(headers,rows){return '\uFEFF'+[headers].concat(rows).map(function(row){return row.map(csvValue).join(',')}).join('\r\n')}
function exportInventory(){var rows=items.slice().sort(function(a,b){return a.code.localeCompare(b.code,'es',{numeric:true})}).map(function(p){return [p.code,p.barcode||'',p.name||'',canonicalCategory(p.cat),p.price,sellingPrice(p),p.stock,minStock(p),p.salePrice==null?'sugerido':'personalizado',r2((sellingPrice(p)-p.price)*p.stock)]});dl('inventario-'+dayKey(Date.now())+'.csv',csvText(['codigo','codigo_barras','nombre','categoria','costo_compra','precio_venta','stock','stock_minimo','modo_precio','ganancia_estimada'],rows),'text/csv;charset=utf-8');say('m3','Archivo CSV del inventario generado.')}
function exportSales(){var rows=groups().filter(saleMatches).reduce(function(l,g){return l.concat(g.l)},[]).sort(function(a,b){return b.ts-a.ts}).map(function(s){return [iso(s.ts),dateText(s.ts),s.saleId||s.uid,s.code,s.name||'',s.cat||'',s.qty,r2(s.price),saleCents(s)/100,saleCostCents(s)/100,(saleCents(s)-saleCostCents(s))/100]});dl('ventas-'+rg+'-'+dayKey(Date.now())+'.csv',csvText(['fecha_iso','fecha_local','venta_id','codigo','nombre','categoria','cantidad','precio_unitario','total_venta','costo_total','ganancia'],rows),'text/csv;charset=utf-8');say('m4','CSV generado con el periodo seleccionado.')}
function exportMovements(){var rows=auditRows().map(function(m){return [iso(m.ts),m.code,m.name||'',MOVE_NAMES[m.type]||m.type,m.qty,m.before==null?'':m.before,m.after==null?'':m.after,m.note||'']});dl('movimientos-'+dayKey(Date.now())+'.csv',csvText(['fecha','codigo','nombre','movimiento','cantidad','stock_antes','stock_despues','nota'],rows),'text/csv;charset=utf-8')}
function parseCSV(text){
 text=String(text).replace(/^\uFEFF/,'');var first=text.split(/\r?\n/)[0]||'',delimiter=first.includes('\t')?'\t':first.split(';').length>first.split(',').length?';':',';
 var rows=[],row=[],field='',quoted=false;
 for(var i=0;i<text.length;i++){var ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++}else quoted=!quoted}else if(ch===delimiter&&!quoted){row.push(field);field=''}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(function(v){return v.trim()}))rows.push(row);row=[];field=''}else field+=ch}
 if(quoted)throw new Error('Hay comillas sin cerrar en la lista.');row.push(field);if(row.some(function(v){return v.trim()}))rows.push(row);return rows;
}
function cleanI(x){
 if(!x||!up(x.code)||!validMoney(Number(x.price))||!Number.isInteger(Number(x.stock))||Number(x.stock)<0||Number(x.stock)>MAX_STOCK)return null;
 var now=Date.now(),old=find(x.code),id=UU.test(x.uid||'')?x.uid:old?old.uid:uid();
 return {uid:id,code:up(x.code),barcode:cleanBarcode(x.barcode),name:String(x.name||''),cat:canonicalCategory(x.cat),price:Number(x.price),salePrice:x.salePrice!=null&&validMoney(Number(x.salePrice))?Number(x.salePrice):null,minStock:Number.isInteger(x.minStock)&&x.minStock>=0?x.minStock:3,stock:Number(x.stock),cur:x.cur==='USD'?'USD':'BOB',createdAt:Number(x.createdAt)||now,updatedAt:Number(x.updatedAt)||now,deleted:!!x.deleted,priceUsd:x.priceUsd,rate:x.rate};
}
function cleanS(x){
 if(!x||!up(x.code)||!Number.isInteger(Number(x.qty))||x.qty<=0||!validMoney(Number(x.price))||!validMoney(Number(x.cost))||!Number.isFinite(Number(x.ts)))return null;
 var id=UU.test(x.uid||'')?x.uid:uid(),total=x.total!=null?Number(x.total):r2(x.qty*x.price);if(!validMoney(total))return null;
 return {uid:id,saleId:UU.test(x.saleId||'')?x.saleId:id,pid:UU.test(x.pid||'')?x.pid:undefined,code:up(x.code),name:String(x.name||''),cat:String(x.cat||''),qty:Number(x.qty),price:Number(x.price),total:total,cost:Number(x.cost),ts:Number(x.ts),cur:x.cur==='USD'?'USD':'BOB',ccur:x.ccur==='USD'?'USD':'BOB',createdAt:Number(x.createdAt)||Number(x.ts),updatedAt:Number(x.updatedAt)||Number(x.ts),deleted:!!x.deleted};
}
function cleanM(x){if(!x||!UU.test(x.uid||'')||!up(x.code)||!Number.isInteger(x.qty)||!Number.isInteger(x.before)||!Number.isInteger(x.after)||!Number.isFinite(x.ts))return null;return {uid:x.uid,pid:UU.test(x.pid||'')?x.pid:null,code:up(x.code),name:String(x.name||''),cat:String(x.cat||''),type:String(x.type||'ajuste'),qty:x.qty,before:x.before,after:x.after,ref:UU.test(x.ref||'')?x.ref:null,note:String(x.note||''),actor:UU.test(x.actor||'')?x.actor:null,ts:x.ts,createdAt:x.createdAt||x.ts}}
async function restoreData(data,replace){
 var rawItems=Array.isArray(data)?data:data.items,rawSales=Array.isArray(data)?[]:data.sales||[],rawMoves=Array.isArray(data)?[]:data.movements||[];
 if(!Array.isArray(rawItems)||!Array.isArray(rawSales)||!Array.isArray(rawMoves))throw new Error('Formato de respaldo no válido.');
 var legacyMatches=new Map();
 function legacyKey(s){return [Number(s.ts),up(s.code),Number(s.qty),r2(Number(s.price))].join('|')}
 sales.concat(goneS).forEach(function(s){var k=legacyKey(s);if(!legacyMatches.has(k))legacyMatches.set(k,[]);legacyMatches.get(k).push(s)});
 var incoming=rawItems.map(cleanI),incomingSales=rawSales.map(function(x){var s=cleanS(x);if(s&&!UU.test(x.uid||'')){var list=legacyMatches.get(legacyKey(x)),old=list&&list.shift();if(old){s.uid=old.uid;s.saleId=old.saleId;s.pid=old.pid}}return s}),incomingMoves=rawMoves.map(cleanM);
 var activeCodes=new Set();incoming.forEach(function(p){if(p&&!p.deleted){if(activeCodes.has(p.code))throw new Error('El respaldo contiene códigos de producto duplicados.');activeCodes.add(p.code)}});
 if(incoming.some(function(x){return !x})||incomingSales.some(function(x){return !x})||incomingMoves.some(function(x){return !x}))throw new Error('El respaldo contiene datos inválidos. No se modificó el inventario.');
 var current=items.concat(gone),currentSales=sales.concat(goneS),byId=new Map(current.map(function(p){return [p.uid,p]})),bySaleId=new Map(currentSales.map(function(s){return [s.uid,s]})),pchanges=[],schanges=[],seenProducts=new Set(),seenSales=new Set();
 incoming.forEach(function(p){if(seenProducts.has(p.uid))throw new Error('El respaldo contiene productos duplicados.');seenProducts.add(p.uid);var old=byId.get(p.uid);if(!replace&&(p.deleted||old||find(p.code)))return;if(old)p.id=old.id;p.updatedAt=stamp(old?old.updatedAt:p.updatedAt);pchanges.push(p)});
 incomingSales.forEach(function(s){if(seenSales.has(s.uid))throw new Error('El respaldo contiene ventas duplicadas.');seenSales.add(s.uid);var old=bySaleId.get(s.uid);if(!replace&&(s.deleted||old))return;if(old)s.id=old.id;s.updatedAt=stamp(old?old.updatedAt:s.updatedAt);schanges.push(s)});
 if(replace){current.forEach(function(p){if(!seenProducts.has(p.uid)&&!p.deleted){var row=copy(p);row.deleted=true;row.updatedAt=stamp(p.updatedAt);pchanges.push(row)}});currentSales.forEach(function(s){if(!seenSales.has(s.uid)&&!s.deleted){var row=copy(s);row.deleted=true;row.updatedAt=stamp(s.updatedAt);schanges.push(row)}})}
 var knownMoves=new Set(moves.map(function(m){return m.uid})),extra=incomingMoves.filter(function(m){if(knownMoves.has(m.uid))return false;knownMoves.add(m.uid);return true});
 await tx(pchanges,schanges,null,{type:'restauracion',note:replace?'Restauración de copia':'Incorporación desde copia',extraMoves:extra});await reload();chkMig();return {products:pchanges.length,sales:schanges.length,moves:extra.length};
}
async function restoreFile(file){
 try{var data=JSON.parse(await file.text()),a=Array.isArray(data)?data:data.items;if(!Array.isArray(a))throw new Error('Archivo de respaldo no válido.');
  if(!confirm('Esta copia contiene '+a.filter(function(p){return !p.deleted}).length+' productos. ¿Continuar?'))return;
  var replace=confirm('¿Reemplazar los datos actuales por la copia?\nAceptar: reemplazar y guardar antes una copia de lo actual.\nCancelar: agregar solamente registros que faltan.');
  if(replace)dl('antes-de-restaurar-'+bkName(),pack(),'application/json');var result=await restoreData(data,replace);say('m3','Copia restaurada. '+result.products+' productos procesados.');
 }catch(e){say('m3',e.message||'No se pudo restaurar la copia.')}
}
function needMig(){return items.concat(gone).some(function(p){return p.cur==='USD'})||sales.concat(goneS).some(function(s){return s.cur==='USD'||s.ccur==='USD'})}
function chkMig(){if(needMig())$('mg').style.display='flex'}
async function convertCurrency(){
 var rate=num($('mr').value);if(!(rate>0)){say('mm','Escribe un tipo de cambio válido.');return}
 dl('antes-de-convertir-'+bkName(),pack(),'application/json');var products=[],lines=[];
 items.concat(gone).forEach(function(p){if(p.cur==='USD'){var row=copy(p);row.priceUsd=row.price;row.price=r2(row.price*rate);if(row.salePrice!=null)row.salePrice=r2(row.salePrice*rate);row.cur='BOB';row.rate=rate;row.updatedAt=stamp(row.updatedAt);products.push(row)}});
 sales.concat(goneS).forEach(function(s){if(s.cur==='USD'||s.ccur==='USD'){var row=copy(s);if(row.cur==='USD'){row.total=r2(saleCents(row)/100*rate);row.price=r2(row.price*rate)}if(row.ccur==='USD')row.cost=r2(row.cost*rate);row.cur=row.ccur='BOB';row.updatedAt=stamp(row.updatedAt);lines.push(row)}});
 try{await tx(products,lines,null,{type:'edicion',note:'Conversión a bolivianos'});$('mg').style.display='none';await reload();toast('Precios convertidos a bolivianos.')}catch(e){say('mm','No se pudo convertir. Los datos anteriores se conservaron.')}
}


var TABS=['P','I','V','H'],currentTab='P';
function tab(value){
 currentTab=value;
 TABS.forEach(function(k){var on=k===value;$('p'+k).style.display=on?'':'none';var b=$('t'+k);b.className=on?'on':'';b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1});
 if(value==='I')render();else if(value==='V'){renderS();rcart()}else if(value==='H')renderS();else renderDash();
 window.scrollTo(0,0);
}
TABS.forEach(function(k){$('t'+k).onclick=function(){tab(k)}});
document.querySelector('.main-nav').addEventListener('keydown',function(e){if(!/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key))return;e.preventDefault();var i=TABS.indexOf(currentTab);i=e.key==='Home'?0:e.key==='End'?TABS.length-1:(i+(e.key==='ArrowRight'?1:TABS.length-1))%TABS.length;tab(TABS[i]);$('t'+TABS[i]).focus()});
$('newProduct').onclick=function(){openProduct()};$('closeProduct').onclick=function(){closeDialog('productDialog')};$('fx').onclick=function(){closeDialog('productDialog')};
$('openTools').onclick=function(){info();openDialog('toolsDialog')};$('closeTools').onclick=function(){closeDialog('toolsDialog')};
$('closeSale').onclick=$('backToSale').onclick=function(){closeDialog('saleDialog')};$('confirmSale').onclick=commitSale;$('cf').onclick=reviewSale;
['productDialog','toolsDialog','saleDialog','movementDialog'].forEach(function(id){var d=$(id);d.addEventListener('cancel',function(e){if((id==='saleDialog'&&saleSaving)||(id==='productDialog'&&productSaving))e.preventDefault()});d.addEventListener('click',function(e){if(e.target!==d)return;var r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog(id)})});
$('q').oninput=function(){shown=PG;render()};$('q').onkeydown=function(e){if(e.key!=='Enter')return;e.preventDefault();var v=this.value.trim();if(v)inventoryScan(v,true)};$('sortProducts').onchange=$('lowOnly').onchange=function(){shown=PG;render()};$('more').onclick=function(){shown+=PG;render()};
$('categoryFilters').onclick=function(e){var b=e.target.closest('button');if(!b)return;activeCategory=b.dataset.category==='all'?null:categoryOptions[Number(b.dataset.category)];shown=PG;render()};
$('fCat').onchange=function(){$('newCategoryField').hidden=this.value!=='__new__';if(!this.hidden&&this.value==='__new__')$('fCatNew').focus()};
$('fCatNew').onblur=function(){var value=canonicalCategory(this.value),existing=categories().find(function(c){return nrm(c)===nrm(value)});if(existing)categorySelect(existing)};
$('fC').oninput=function(){this.value=up(this.value);fsug()};$('fP').oninput=updatePriceSuggestion;$('fSale').oninput=function(){formPriceManual=true;updatePriceSuggestion()};$('useSuggested').onclick=function(){formPriceManual=false;updatePriceSuggestion()};
bindScanner();
$('fBar').onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();var v=cleanBarcode(this.value);if(v)applyBarcodeToForm(v);else $('fName').focus()}};
$('fb').onclick=function(){keepAdding=false;save()};$('fbAgain').onclick=function(){keepAdding=true;save()};$('fab').onclick=doAdd;$('fac').onclick=function(){closeAdd();fsug();$('fC').focus()};
$('fs').onclick=function(e){var b=e.target.closest('button');if(b){var p=byU(b.dataset.u);if(p)openAdd(p)}};
$('fq').onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();doAdd()}};
[['fC','fBar'],['fName','fCat'],['fCatNew','fP'],['fP','fSale'],['fSale','fS'],['fS','fMin']].forEach(function(pair){$(pair[0]).onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();if(pair[0]==='fC'&&!editId){var old=find($('fC').value);if(old){openAdd(old);return}}$(pair[1]).focus()}}});
$('fMin').onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();keepAdding=false;save()}};
$('list').onclick=function(e){var b=e.target.closest('button');if(!b)return;var action=b.dataset.a;
 if(action==='new'){openProduct();return}if(action==='clear'){$('q').value='';$('lowOnly').checked=false;activeCategory=null;shown=PG;render();return}
 var p=byU(b.dataset.u);if(!p)return;if(action==='e')openProduct(p);else if(action==='h')openMovements(p);
};
$('quickSaleList').onclick=function(e){var b=e.target.closest('button');if(b&&!b.disabled)addToCart(byU(b.dataset.u))};
$('sq').oninput=sres;$('sq').onkeydown=function(e){if(e.key!=='Enter')return;e.preventDefault();var v=this.value.trim();if(!v)return;var p=byScan(v);if(p){saleScan(p,true);return}var btns=$('sr').querySelectorAll('button.rs:not([disabled])');if(btns.length===1)addToCart(byU(btns[0].dataset.u))};$('sr').onclick=function(e){var b=e.target.closest('button');if(b&&!b.disabled)addToCart(byU(b.dataset.u))};
$('cart').oninput=function(e){if(!e.target.classList.contains('pi'))return;var l=cart.find(function(l){return l.u===e.target.dataset.u});if(l){l.pr=e.target.value;l.autoPrice=false;calc()}};
$('cart').onclick=function(e){var b=e.target.closest('button');if(!b||b.disabled)return;var l=cart.find(function(l){return l.u===b.dataset.u});if(!l)return;var p=byU(l.u),action=b.dataset.a;
 if(action==='r'){cart=cart.filter(function(row){return row!==l});rcart();return}if(!p)return;
 if(action==='p'&&l.q<p.stock)l.q++;else if(action==='m'&&l.q>1)l.q--;else if(action==='suggest')l.autoPrice=true;else if(action==='edit')l.edit=true;else if(action==='done')l.edit=false;
 if(l.autoPrice)l.pr=String(r2(sellingPrice(p)*l.q));rcart();
};
$('rgb').onclick=function(e){var b=e.target.closest('button');if(!b)return;rg=b.dataset.r;sSh=SP;$('rangeFields').hidden=rg!=='r';Array.from($('rgb').children).forEach(function(x){x.className=x===b?'on':'';x.setAttribute('aria-pressed',String(x===b))});renderS()};
$('sm').onclick=function(){sSh+=SP;renderS()};$('sl').onclick=function(e){var b=e.target.closest('button');if(b)cancelSale(b.dataset.k)};
$('chartDays').onchange=renderReports;$('moreSlow').onclick=function(){allSlow=!allSlow;renderReports()};
$('openHistory').onclick=function(){openMovements()};$('closeMovements').onclick=function(){closeDialog('movementDialog')};$('movementQuery').oninput=$('movementType').onchange=function(){movementShown=MOVEMENT_PAGE;renderMovements()};$('moreMovements').onclick=function(){movementShown+=MOVEMENT_PAGE;renderMovements()};$('exportMovements').onclick=exportMovements;
$('ib').onclick=importList;bindBusiness();bindProtections();$('cp').onclick=exportInventory;$('cs').onclick=exportSales;$('bk').onclick=downloadBackup;$('sh').onclick=shareBackup;$('rs').onclick=function(){$('rf').click()};$('rf').onchange=function(){var f=this.files[0];this.value='';if(f)restoreFile(f)};
$('sy').onclick=$('conn').onclick=manualSync;$('rejectedOk').onclick=function(){localStorage.removeItem(REJECT_KEY);renderNotice()};$('deviceName').onchange=function(){var v=this.value.trim().slice(0,40);if(v)localStorage.setItem('pa-device',v);else{localStorage.removeItem('pa-device');this.value=deviceName()}};$('ab').onclick=login;$('ap').onkeydown=function(e){if(e.key==='Enter')login()};$('lo').onclick=logout;$('mb').onclick=convertCurrency;
async function hs(s){var b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pa'+s));return Array.from(new Uint8Array(b)).map(function(n){return n.toString(16).padStart(2,'0')}).join('')}
$('lb').onclick=async function(){if(await hs($('lp').value)===localStorage.getItem('inv-pin')){$('lk').style.display='none';$('lp').value='';$('lm').textContent=''}else say('lm','PIN incorrecto.')};$('lp').onkeydown=function(e){if(e.key==='Enter')$('lb').click()};
$('pn').onclick=async function(){var value=prompt('PIN de 4 a 8 números. Déjalo vacío para quitarlo:');if(value===null)return;if(!value){localStorage.removeItem('inv-pin');say('m3','PIN quitado.');return}if(!/^\d{4,8}$/.test(value)){say('m3','El PIN debe tener de 4 a 8 números.');return}localStorage.setItem('inv-pin',await hs(value));say('m3','PIN guardado.')};
$('themeSelect').value=paTheme.get();$('themeSelect').onchange=function(){paTheme.set(this.value)};
window.addEventListener('online',function(){stat();sync()});window.addEventListener('offline',stat);document.addEventListener('visibilitychange',function(){if(!document.hidden)sync()});setInterval(sync,45000);
// Un fallo inesperado nunca deja la app sin respuesta.
window.addEventListener('unhandledrejection',function(){saleSaving=false;productSaving=false;toast('Algo salió mal. Tus datos guardados siguen a salvo; inténtalo de nuevo.')});


async function init(){
 try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}catch(e){}
 if(localStorage.getItem('inv-pin'))$('lk').style.display='flex';
 try{DB=await openDB();items=liveOnly(await all('items'));sales=liveS(await all('sales'));moves=await all('moves')}catch(e){DB=null;showLogin('No se pudo abrir el almacenamiento local. Cierra otras pestañas de la app y vuelve a abrirla.');$('ab').disabled=true;return}
 try{
  var old=JSON.parse(localStorage.getItem('inv-audifonos')||'null');
  if(Array.isArray(old)&&old.length&&!localStorage.getItem('inv-migrado')){var add=old.map(cleanI).filter(function(p){return p&&!find(p.code)});if(add.length){await tx(add,[],null,{type:'alta',note:'Importado desde una versión anterior'});items=liveOnly(await all('items'))}localStorage.setItem('inv-migrado','1')}
 }catch(e){toast('No se pudieron importar los datos de una versión anterior.')}
 try{await upgradeLocal();await adoptLegacy()}catch(e){toast('No se pudo revisar la copia local. Recarga la app.')}
 render();renderS();rcart();info();chkMig();await authBoot();
}
document.addEventListener('DOMContentLoaded',function(){init();startUpdates()});
