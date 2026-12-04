'use strict';
// Panel del día, búsqueda rápida e importación de CSV.

// Cuadro de confirmación propio (botones grandes). Devuelve una promesa.
function ask(o){
 var d=$('confirmDialog');
 if(d.open)return Promise.resolve(false);
 $('confirmTitle').textContent=o.title;$('confirmBody').innerHTML=o.html||'';
 $('confirmYes').textContent=o.yes||'Confirmar';$('confirmNo').textContent=o.no||'Cancelar';
 d.returnValue='';d.showModal();$('confirmNo').focus();
 return new Promise(function(resolve){d.addEventListener('close',function done(){d.removeEventListener('close',done);resolve(d.returnValue==='si')})});
}
// Aviso de cambios muy bruscos: precios x3, stock x10 (y al menos 20 unidades).
function bigChange(old,next,kind){
 old=Number(old);next=Number(next);if(!(old>0)||next===old)return '';
 var limit=kind==='precio'?3:10,big=kind==='precio'||Math.abs(next-old)>=20;
 if(big&&next>=old*limit)return 'sube '+fmt(next/old)+' veces';
 if(big&&next<=old/limit)return next===0?'queda en cero':'baja '+fmt(old/next)+' veces';
 return '';
}
function startOfDay(daysAgo){var d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(daysAgo||0));return d.getTime()}
function saleGroups(rows){var map=new Map();rows.forEach(function(s){var k=s.saleId||s.uid,g=map.get(k);if(!g){g={k:k,ts:s.ts,l:[]};map.set(k,g)}g.l.push(s)});return Array.from(map.values()).sort(function(a,b){return b.ts-a.ts})}
function topSold(since,limit){
 var map=new Map();
 sales.forEach(function(s){if(s.deleted||s.ts<since)return;var p=(s.pid&&byU(s.pid))||find(s.code),k=p?p.uid:up(s.code),r=map.get(k);if(!r){r={code:p?p.code:s.code,name:(p&&p.name)||s.name||'',qty:0,value:0};map.set(k,r)}r.qty+=s.qty;r.value+=saleCents(s)});
 return Array.from(map.values()).sort(function(a,b){return b.qty-a.qty||b.value-a.value}).slice(0,limit);
}
function reportRow(title,sub,right,extra){return '<div class="report-row">'+(extra||'')+'<div><b>'+esc(title)+'</b><span class="mu">'+esc(sub)+'</span></div>'+right+'</div>'}
function renderDash(){
 if(!$('dashStats'))return;
 var today=sales.filter(function(s){return !s.deleted&&s.ts>=startOfDay()}),value=0,cost=0;
 today.forEach(function(s){value+=saleCents(s);cost+=saleCostCents(s)});
 var count=saleGroups(today).length;
 $('dashDate').textContent=new Date().toLocaleDateString('es-BO',{weekday:'long',day:'numeric',month:'long'});
 $('dashStats').innerHTML='<div class="st st-hero"><span>Vendido hoy</span><b id="dashTotal">'+bs(value/100)+'</b></div><div class="st"><span>Ventas</span><b id="dashCount">'+count+'</b></div><div class="st"><span>Ganancia</span><b class="'+(value<cost?'loss':'profit')+'">'+bs((value-cost)/100)+'</b></div>';
 var low=items.filter(function(p){return p.stock===0||isLow(p)}).sort(function(a,b){return a.stock-b.stock||a.code.localeCompare(b.code)});
 $('dashLowCount').textContent=low.length;
 $('dashLow').innerHTML=low.length?low.slice(0,5).map(function(p){return reportRow(p.name||p.code,p.code+' · '+canonicalCategory(p.cat),'<span class="stock-badge '+(p.stock?'low':'empty')+'">'+(p.stock?p.stock+' uds':'Agotado')+'</span><button class="g small" data-a="e" data-u="'+p.uid+'" aria-label="Reponer '+esc(p.code)+'">Reponer</button>')}).join(''):'<p class="compact-empty">Ningún producto está por debajo de su aviso.</p>';
 $('dashLowAll').hidden=low.length<=5;
 var top=topSold(startOfDay(29),5);
 $('dashTop').innerHTML=top.length?top.map(function(p,i){return reportRow(p.name||p.code,p.code+' · '+bs(p.value/100),'<strong>'+p.qty+' uds</strong>','<span class="rank">'+(i+1)+'</span>')}).join(''):'<p class="compact-empty">Aún no hay ventas en los últimos 30 días.</p>';
 var last=saleGroups(sales.filter(function(s){return !s.deleted})).slice(0,4);
 $('dashLast').innerHTML=last.length?last.map(function(g){var t=g.l.reduce(function(n,s){return n+saleCents(s)},0);return reportRow(g.l.map(function(s){return s.qty+'× '+(s.name||s.code)}).join(', '),dateText(g.ts),'<strong>'+bs(t/100)+'</strong>')}).join(''):'<p class="compact-empty">Todavía no hay ventas.</p>';
 quickSearch();
}
function quickSearch(){
 var q=$('gq').value.trim();
 if(!q){$('gr').innerHTML='';return}
 var found=items.filter(function(p){return productMatches(p,q)}).slice(0,8);
 $('gr').innerHTML=found.length?found.map(function(p){return reportRow(p.name||p.code,p.code+' · '+bs(sellingPrice(p))+' · '+(p.stock?p.stock+' uds':'agotado'),'<button class="small" data-a="v" data-u="'+p.uid+'"'+(p.stock<1?' disabled':'')+' aria-label="Vender '+esc(p.code)+'">Vender</button><button class="g small" data-a="e" data-u="'+p.uid+'" aria-label="Editar '+esc(p.code)+'">Editar</button>')}).join(''):'<p class="compact-empty">Sin coincidencias para «'+esc(q)+'».</p>';
}

/* Importar CSV */
function readTextFile(file){return file.arrayBuffer().then(function(b){try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch(e){return new TextDecoder('windows-1252').decode(b)}})}
function planImport(text){
 var rows=parseCSV(text);if(!rows.length)throw new Error('Pega una lista o elige un archivo con productos.');
 var ix={code:0,cat:1,cost:2,stock:3,name:-1,sale:-1,min:-1,mode:-1,bar:-1},headers=rows[0].map(function(s){return nrm(s).trim().replace(/[_ ]+/g,' ')}),first=1;
 if(headers.indexOf('codigo')>=0){rows.shift();first=2;
  var col=function(names){return headers.findIndex(function(h){return names.indexOf(h)>=0})};
  ix={code:col(['codigo']),cat:col(['categoria']),cost:col(['costo compra','precio','precio compra','costo']),stock:col(['stock']),name:col(['nombre']),sale:col(['precio venta']),min:col(['stock minimo']),mode:col(['modo precio']),bar:col(['codigo barras','codigo de barras','barcode','ean'])};
  if(ix.cost<0)throw new Error('Falta la columna del costo (costo_compra).');
 }
 var changes=new Map(),errors=[],barcodes=new Map();
 rows.forEach(function(r,n){
  var line=n+first,code=up(r[ix.code]),old=changes.get(code)||find(code);
  var price=num(r[ix.cost]),stock=ix.stock>=0&&r[ix.stock]!==undefined&&r[ix.stock].trim()!==''?quantity(r[ix.stock]):old?old.stock:0;
  var sale=ix.sale>=0&&String(r[ix.sale]||'').trim()!==''?num(r[ix.sale]):null,threshold=ix.min>=0?quantity(r[ix.min]||'3'):old?minStock(old):3;
  var why=!code?'falta el código':!validMoney(price)?'costo no válido':!Number.isInteger(stock)?'stock no válido':!Number.isInteger(threshold)?'stock mínimo no válido':sale!=null&&!validMoney(sale)?'precio de venta no válido':'';
  var bar=ix.bar>=0?cleanBarcode(r[ix.bar]):'';
  if(!why&&bar){var owner=findBarcode(bar),seen=barcodes.get(up(bar));if((owner&&up(owner.code)!==code)||(seen&&seen!==code))why='código de barras repetido';else barcodes.set(up(bar),code)}
  if(why){errors.push('Fila '+line+': '+why);return}
  var p=old?copy(old):{uid:uid(),createdAt:Date.now(),salePrice:null,minStock:3,name:'',barcode:''};
  Object.assign(p,{code:code,cat:canonicalCategory((ix.cat>=0&&r[ix.cat])||(old&&old.cat)||''),price:price,stock:stock,minStock:threshold,cur:'BOB',updatedAt:stamp(p.updatedAt)});
  if(ix.bar>=0&&bar)p.barcode=bar;if(ix.name>=0&&r[ix.name])p.name=r[ix.name].trim();
  if(ix.sale>=0)p.salePrice=ix.mode>=0&&nrm(r[ix.mode])==='sugerido'?null:sale;
  changes.set(code,p);
 });
 return {products:Array.from(changes.values()),errors:errors};
}
function importSummary(plan){
 var fresh=plan.products.filter(function(p){return !find(p.code)}),updated=plan.products.filter(function(p){return find(p.code)}),risky=[];
 var diffs=updated.map(function(p){var old=find(p.code),list=[];[['Costo',old.price,p.price,bs,'precio'],['Venta',sellingPrice(old),sellingPrice(p),bs,'precio'],['Stock',old.stock,p.stock,String,'stock']].forEach(function(f){if(f[1]!==f[2]){var w=bigChange(f[1],f[2],f[4]);if(w)risky.push(p.code+' · '+f[0]+': '+w);list.push(f[0]+' '+f[3](f[1])+' → '+f[3](f[2]))}});return list.length?p.code+': '+list.join(' · '):''}).filter(Boolean);
 function block(title,list){return list.length?'<h3>'+title+'</h3><ul class="plain">'+list.slice(0,30).map(function(t){return '<li>'+esc(t)+'</li>'}).join('')+(list.length>30?'<li>… y '+(list.length-30)+' más</li>':'')+'</ul>':''}
 return '<div class="stats"><div class="st"><b>'+fresh.length+'</b><span>Nuevos</span></div><div class="st"><b>'+updated.length+'</b><span>Actualizados</span></div><div class="st"><b>'+plan.errors.length+'</b><span>Con error</span></div></div>'+(risky.length?'<div class="warn-box">'+block('⚠ Cambios muy bruscos',risky)+'</div>':'')+block('Cambios',diffs)+block('Filas que se omitirán',plan.errors);
}
async function importList(){
 var plan;try{plan=planImport($('it').value)}catch(e){say('m2',e.message);return}
 if(!plan.products.length){say('m2','No hay filas válidas.\n'+plan.errors.slice(0,5).join('\n'));return}
 if(!(await ask({title:'Revisa la importación',html:importSummary(plan),yes:'Importar '+plan.products.length+' productos'})))return;
 $('ib').disabled=true;
 try{await tx(plan.products,[],null,{type:'importacion',note:'Carga de lista de productos'});await reload();$('it').value='';say('m2',plan.products.length+' productos guardados'+(plan.errors.length?'; '+plan.errors.length+' filas omitidas por datos inválidos.':'.'))}
 catch(e){await reload();say('m2','No se pudo importar. Se conservaron los datos anteriores.')}
 finally{$('ib').disabled=false}
}
function csvTemplate(){dl('plantilla-productos.csv',csvText(['codigo','codigo_barras','nombre','categoria','costo_compra','precio_venta','stock','stock_minimo'],[['EJ-001','','Audífonos de ejemplo','Audífonos',50,90,10,3]]),'text/csv;charset=utf-8')}

function bindBusiness(){
 $('gq').oninput=quickSearch;
 $('gq').onkeydown=function(e){if(e.key!=='Enter')return;e.preventDefault();var p=byScan(this.value.trim());if(p){$('gq').value=p.code;quickSearch()}};
 $('pP').addEventListener('click',function(e){var b=e.target.closest('button[data-u]');if(!b)return;var p=byU(b.dataset.u);if(!p)return;if(b.dataset.a==='v'){tab('V');addToCart(p);$('gq').value=''}else openProduct(p)});
 $('dashSell').onclick=function(){tab('V');$('sq').focus()};
 $('dashAdd').onclick=function(){openProduct()};
 $('dashLowAll').onclick=function(){clearInventoryFilters();$('lowOnly').checked=true;tab('I')};
 $('csvPick').onclick=function(){$('csvFile').click()};
 $('csvFile').onchange=async function(){var f=this.files[0];this.value='';if(!f)return;if(f.size>2e6){say('m2','El archivo es demasiado grande (máximo 2 MB).');return}try{$('it').value=await readTextFile(f);await importList()}catch(e){say('m2','No se pudo leer el archivo.')}};
 $('csvTemplate').onclick=csvTemplate;$('csvExport').onclick=function(){exportInventory();toast('Inventario exportado en CSV.')};
 $('confirmYes').onclick=function(){$('confirmDialog').close('si')};$('confirmNo').onclick=$('confirmClose').onclick=function(){$('confirmDialog').close('no')};
 $('hQ').oninput=function(){sSh=SP;renderS()};$('hFrom').onchange=$('hTo').onchange=function(){sSh=SP;renderS()};
 $('historyMoves').onclick=function(){openMovements()};
 document.addEventListener('keydown',function(e){if(e.key!=='/'||/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)||document.querySelector('dialog[open]')||!usr)return;e.preventDefault();tab('P');$('gq').focus()});
}
