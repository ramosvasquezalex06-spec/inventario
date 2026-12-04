'use strict';
// Protección contra errores: confirmación, deshacer, archivo y toques accidentales.

/* Deshacer: visible unos segundos después de cada cambio. */
var UNDO_MS=12000,undoTimer=null,undoAction=null;
function hideUndo(){clearTimeout(undoTimer);undoAction=null;$('undoBar').hidden=true}
function showUndo(label,action){
 clearTimeout(undoTimer);undoAction=action;toast('');
 $('undoText').textContent=label;var bar=$('undoBar');bar.hidden=false;
 var line=$('undoProgress');line.style.animation='none';void line.offsetWidth;line.style.animation='';line.style.animationDuration=UNDO_MS+'ms';
 undoTimer=setTimeout(hideUndo,UNDO_MS);
}
async function runUndo(){
 var action=undoAction;hideUndo();if(!action)return;
 try{var done=await action();if(done!==false)toast('Cambio deshecho.')}catch(e){await reload();toast('No se pudo deshacer. Revisa el inventario.')}
}
var EDIT_FIELDS=['code','barcode','name','cat','price','salePrice','minStock','deleted'];
function snapshotOf(p){var s={stock:p.stock};EDIT_FIELDS.forEach(function(k){s[k]=p[k]});return s}
// Devuelve un producto a como estaba. El stock se corrige por diferencia, para no pisar ventas posteriores.
function undoEdit(uidProduct,before,after){return async function(){
 var p=byU(uidProduct);if(!p){toast('El producto ya no está disponible.');return false}
 var stock=p.stock+(before.stock-after.stock);
 if(stock<0){toast('No se puede deshacer: el stock quedaría en negativo.');return false}
 var owner=find(before.code);if(owner&&owner!==p){toast('No se puede deshacer: el código '+before.code+' ya está en uso.');return false}
 EDIT_FIELDS.forEach(function(k){p[k]=before[k]});p.stock=stock;p.updatedAt=stamp(p.updatedAt);
 await tx([p],[],null,{note:'Cambio deshecho'});render();renderS();rcart();
}}

/* Resumen "valor anterior → valor nuevo". */
var FIELD_LABELS={code:'Código',barcode:'Código de barras',name:'Nombre',cat:'Categoría',price:'Costo',salePrice:'Precio de venta',minStock:'Avisar con menos de',stock:'Stock'};
function showValue(k,v,p){
 if(k==='price')return bs(v);
 if(k==='salePrice')return v==null?bs(recommended(p))+' (sugerido)':bs(v);
 return v===''||v==null?'—':String(v);
}
function diffRows(before,after){
 var rows=[];
 Object.keys(FIELD_LABELS).forEach(function(k){
  if((before[k]==null?'':before[k])===(after[k]==null?'':after[k]))return;
  var warn='';
  if(k==='price'||k==='stock')warn=bigChange(before[k],after[k],k==='stock'?'stock':'precio');
  if(k==='salePrice')warn=bigChange(sellingPrice(before),sellingPrice(after),'precio');
  rows.push({label:FIELD_LABELS[k],from:showValue(k,before[k],before),to:showValue(k,after[k],after),warn:warn});
 });
 return rows;
}
function diffHtml(title,rows){
 var risky=rows.some(function(r){return r.warn});
 return '<p class="dialog-description">'+esc(title)+'</p>'+(risky?'<p class="warn-box warn-title" role="alert">⚠ Hay un cambio muy brusco. Revisa que no falte o sobre un número.</p>':'')+'<ul class="diff">'+rows.map(function(r){return '<li'+(r.warn?' class="risky"':'')+'><span>'+esc(r.label)+'</span><div><s>'+esc(r.from)+'</s> <b aria-label="cambia a">→</b> <strong>'+esc(r.to)+'</strong></div>'+(r.warn?'<em>⚠ '+esc(r.warn)+'</em>':'')+'</li>'}).join('')+'</ul>';
}
function changeText(label,v){
 if(label==='Archivado')return v?'sí':'no';
 if((label==='Costo'||label==='Precio de venta')&&v!=='')return bs(v);
 if(v==='')return label==='Precio de venta'?'sugerido':'—';
 return String(v);
}
function changesHtml(m){
 if(!m.changes)return '';
 return '<ul class="changes">'+Object.keys(m.changes).map(function(k){var c=m.changes[k];return '<li>'+esc(k)+': '+esc(changeText(k,c[0]))+' → <b>'+esc(changeText(k,c[1]))+'</b></li>'}).join('')+'</ul>';
}

/* Archivo: nada se borra de verdad. */
async function archiveProduct(p){
 if(cart.some(function(l){return l.u===p.uid})){say('m1','Quita primero este producto de la venta pendiente.');return}
 var id=p.uid;
 if(!(await ask({title:'¿Archivar producto?',html:'<p><b>'+esc(p.code)+'</b> '+esc(p.name||'')+'</p><p class="mu">Dejará de aparecer en el inventario. Puedes restaurarlo cuando quieras en «Archivados»; sus ventas e historial se conservan.</p>',yes:'Sí, archivar'})))return;
 p=byU(id);if(!p)return;
 try{await setArchived(p,true);closeDialog('productDialog');clr();showUndo(p.code+' archivado',async function(){var g=gone.find(function(x){return x.uid===id});return g?restoreProduct(g,true):false})}
 catch(e){await reload();toast('No se pudo archivar el producto.')}
}
async function setArchived(p,archived){
 p.deleted=archived;p.updatedAt=stamp(p.updatedAt);
 await tx([p],[],null,{type:archived?'eliminacion':'reactivacion',note:archived?'Archivado':'Restaurado del archivo'});
 if(archived){items=items.filter(function(x){return x.uid!==p.uid});gone.push(p)}else{gone=gone.filter(function(x){return x.uid!==p.uid});items.push(p)}
 render();renderS();rcart();renderArchived();
}
async function restoreProduct(p,silent){
 if(find(p.code)){toast('No se puede restaurar: ya existe otro producto con el código '+p.code+'.');return false}
 if(p.barcode&&findBarcode(p.barcode)){toast('No se puede restaurar: su código de barras lo usa otro producto.');return false}
 var id=p.uid;
 try{await setArchived(p,false);if(!silent)showUndo(p.code+' restaurado',async function(){var q=byU(id);if(!q)return false;await setArchived(q,true)});return true}
 catch(e){await reload();toast('No se pudo restaurar.');return false}
}
function renderArchived(){
 var q=$('archivedQuery').value,rows=gone.filter(function(p){return p.deleted&&productMatches(p,q)}).sort(function(a,b){return b.updatedAt-a.updatedAt});
 $('archivedCount').textContent=gone.filter(function(p){return p.deleted}).length;
 if(!$('archivedDialog').open)return;
 $('archivedList').innerHTML=rows.length?rows.slice(0,100).map(function(p){return reportRow(p.name||p.code,p.code+' · stock '+p.stock+' · archivado '+dateText(p.updatedAt),'<button class="g small" data-u="'+p.uid+'" aria-label="Restaurar '+esc(p.code)+'">Restaurar</button>')}).join(''):'<p class="compact-empty">No hay productos archivados.</p>';
}

/* Campos numéricos: teclado numérico, sin letras ni negativos. */
function guardNumbers(){
 document.addEventListener('input',function(e){
  var el=e.target,kind=el.dataset&&el.dataset.num;if(!kind&&el.classList&&el.classList.contains('pi'))kind='dec';if(!kind)return;
  var clean=el.value.replace(kind==='int'?/\D/g:/[^\d.,]/g,'');
  if(clean!==el.value){el.value=clean;toast(kind==='int'?'Solo números enteros, sin signos.':'Solo números positivos.')}
 },true);
}

/* Un deslizamiento para hacer scroll nunca cuenta como toque. */
function guardTouches(){
 var touch=null,lastScroll=0,MOVE=10;
 addEventListener('scroll',function(){lastScroll=Date.now()},{capture:true,passive:true});
 addEventListener('pointerdown',function(e){touch=e.pointerType==='touch'?{x:e.clientX,y:e.clientY,moved:Date.now()-lastScroll<120}:null},{capture:true,passive:true});
 function track(e){if(touch&&e.pointerType==='touch'&&Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>MOVE)touch.moved=true}
 addEventListener('pointermove',track,{capture:true,passive:true});addEventListener('pointerup',track,{capture:true,passive:true});
 addEventListener('click',function(e){
  var t=touch;touch=null;
  if(t&&t.moved&&e.target.closest&&e.target.closest('button,summary,label,input,select')){e.preventDefault();e.stopImmediatePropagation()}
 },true);
}

function bindProtections(){
 guardNumbers();guardTouches();
 $('undoButton').onclick=runUndo;
 $('fArchive').onclick=function(){var p=byU(editId);if(p)archiveProduct(p)};
 $('fRestock').onclick=function(){var p=byU(editId);if(p){openAdd(p);$('fa').scrollIntoView({block:'center'})}};
 $('fHistory').onclick=function(){var p=byU(editId);if(p){closeDialog('productDialog');openMovements(p)}};
 $('openArchived').onclick=function(){$('archivedQuery').value='';openDialog('archivedDialog');renderArchived()};
 $('closeArchived').onclick=function(){closeDialog('archivedDialog')};
 $('archivedQuery').oninput=renderArchived;
 $('archivedList').onclick=function(e){var b=e.target.closest('button');if(!b)return;var p=gone.find(function(x){return x.uid===b.dataset.u});if(p)restoreProduct(p)};
}
