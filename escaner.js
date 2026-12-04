'use strict';
// Escáner de cámara: QR y códigos de barras. Usa BarcodeDetector del navegador y,
// si no existe o le faltan formatos, el respaldo local barcode-detector (ZXing-C++).
var SCAN_FORMATS=['qr_code','ean_13','ean_8','upc_a','code_128','code_39'];
var READS_NEEDED=3,READ_GAP=700,READ_PAUSE=1500,SCAN_EVERY=110;
var SCAN_TEXT={product:['Registrar producto','Escanea el código del producto'],inventory:['Inventario','Escanea para buscar'],sale:['Nueva venta','Escanea los productos']};
var scanMode=null,scanToken=0,camStream=null,camDevices=[],camIndex=-1,torchOn=false,audioCtx=null,fallbackPromise=null,detectorPromise=null,unknownCode='';

/* Acepta un código solo si se lee igual varias veces seguidas, y no lo repite
   mientras siga delante de la cámara. */
function makeConfirmer(){
 var value='',count=0,seen=0,accepted='',acceptedSeen=0,pauseUntil=0;
 return function(read,now){
  if(!read)return null;
  if(read===accepted&&now-acceptedSeen<READ_PAUSE){acceptedSeen=now;return null}
  if(now<pauseUntil)return null;
  count=read===value&&now-seen<=READ_GAP?count+1:1;value=read;seen=now;
  if(count<READS_NEEDED)return null;
  accepted=read;acceptedSeen=now;pauseUntil=now+READ_PAUSE;count=0;value='';
  return read;
 };
}
function loadFallback(){
 if(!fallbackPromise)fallbackPromise=new Promise(function(resolve,reject){
  function ready(){
   var api=window.BarcodeDetectionAPI;if(!api)return reject(new Error('lib'));
   api.prepareZXingModule({overrides:{locateFile:function(path,prefix){return /\.wasm$/.test(path)?new URL('vendor/zxing_reader.wasm',location.href).href:prefix+path}}});
   resolve(api.BarcodeDetector);
  }
  if(window.BarcodeDetectionAPI)return ready();
  var s=document.createElement('script');s.src='vendor/barcode-detector.js';s.onload=ready;s.onerror=function(){fallbackPromise=null;s.remove();reject(new Error('lib'))};document.head.appendChild(s);
 });
 return fallbackPromise;
}
async function createDetector(){
 if('BarcodeDetector' in window){
  try{var native=await window.BarcodeDetector.getSupportedFormats();if(SCAN_FORMATS.every(function(f){return native.indexOf(f)>=0}))return {kind:'nativo',d:new window.BarcodeDetector({formats:SCAN_FORMATS})}}catch(e){}
 }
 var Fallback=await loadFallback();return {kind:'respaldo',d:new Fallback({formats:SCAN_FORMATS})};
}
function getDetector(){if(!detectorPromise)detectorPromise=createDetector().catch(function(e){detectorPromise=null;throw e});return detectorPromise}

function feedback(ok){
 try{if(navigator.vibrate)navigator.vibrate(ok?70:[40,60,40])}catch(e){}
 try{audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume();var o=audioCtx.createOscillator(),g=audioCtx.createGain();o.frequency.value=ok?1250:330;g.gain.value=.09;o.connect(g);g.connect(audioCtx.destination);o.start();o.stop(audioCtx.currentTime+(ok?.1:.24))}catch(e){}
}
function cameraError(e){
 var n=(e&&e.name)||'',m=String((e&&e.message)||e||'');
 if(!window.isSecureContext)return 'La cámara solo funciona si la app se abre con https://. Puedes escribir el código abajo.';
 if(m==='lib')return 'No se pudo cargar el lector. Conéctate a internet una vez; después funcionará sin conexión. Puedes escribir el código abajo.';
 if(/NotAllowed|Permission|Security/i.test(n))return 'Sin permiso para usar la cámara. Actívalo en el candado junto a la dirección (o en Ajustes → Aplicaciones → Permisos) y pulsa «Reintentar». También puedes escribir el código abajo.';
 if(/NotFound|DevicesNotFound|Overconstrained/i.test(n))return 'Este equipo no tiene una cámara disponible. Escribe el código abajo.';
 if(/NotReadable|TrackStart|Abort/i.test(n))return 'Otra aplicación está usando la cámara. Ciérrala y pulsa «Reintentar», o escribe el código abajo.';
 return 'No se pudo abrir la cámara. Pulsa «Reintentar» o escribe el código abajo.';
}
function stopCamera(){
 if(camStream){camStream.getTracks().forEach(function(t){t.stop()});camStream=null}
 torchOn=false;$('scanView').innerHTML='';$('scanView').hidden=true;$('scanTorch').hidden=true;$('scanSwitch').hidden=true;
}
function closeScanner(){scanToken++;stopCamera();if($('scanDialog').open)$('scanDialog').close()}
async function openScanner(mode){
 scanMode=mode;
 $('scanEyebrow').textContent=SCAN_TEXT[mode][0];$('scanTitle').textContent=SCAN_TEXT[mode][1];
 scanNote('');$('scanManual').value='';$('scanDone').hidden=mode!=='sale';
 openDialog('scanDialog');await startCamera();
}
async function startCamera(){
 var token=++scanToken;stopCamera();$('scanRetry').hidden=true;$('scanHint').textContent='Abriendo la cámara…';
 function stale(){return token!==scanToken||!$('scanDialog').open}
 try{
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw {name:'NotFoundError'};
  var video={width:{ideal:1920},height:{ideal:1080}};
  if(camIndex>=0&&camDevices[camIndex])video.deviceId={exact:camDevices[camIndex].deviceId};else video.facingMode={ideal:'environment'};
  var stream=await navigator.mediaDevices.getUserMedia({video:video,audio:false});
  if(stale()){stream.getTracks().forEach(function(t){t.stop()});return}
  camStream=stream;
  var view=$('scanView');view.hidden=false;view.innerHTML='<video playsinline muted autoplay aria-label="Imagen de la cámara"></video><div class="scan-frame" aria-hidden="true"><i></i></div>';
  var el=view.querySelector('video');el.srcObject=stream;await el.play();
  var track=stream.getVideoTracks()[0],caps=track.getCapabilities?track.getCapabilities():{};
  if(caps.focusMode&&caps.focusMode.indexOf('continuous')>=0)track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(function(){});
  $('scanTorch').hidden=!caps.torch;$('scanTorch').setAttribute('aria-pressed','false');
  try{camDevices=(await navigator.mediaDevices.enumerateDevices()).filter(function(d){return d.kind==='videoinput'&&d.deviceId})}catch(e){camDevices=[]}
  $('scanSwitch').hidden=camDevices.length<2;
  var detector=await getDetector();if(stale())return;
  view.dataset.engine=detector.kind;
  $('scanHint').textContent=scanMode==='sale'?'Centra cada código en el marco. Se agregan al carrito solos.':'Centra el código de barras o QR dentro del marco.';
  readLoop(token,el,detector.d);
 }catch(e){if(token===scanToken){stopCamera();$('scanHint').textContent=cameraError(e);$('scanRetry').hidden=false;$('scanManual').focus()}}
}
// Solo se analiza la zona del marco guía.
function frameCrop(video,canvas){
 var w=video.videoWidth,h=video.videoHeight;if(!w||!h)return false;
 var cw=Math.round(w*.86),ch=Math.round(h*.7),scale=Math.min(1,1280/cw);
 canvas.width=Math.round(cw*scale);canvas.height=Math.round(ch*scale);
 canvas.getContext('2d',{willReadFrequently:true}).drawImage(video,(w-cw)/2,(h-ch)/2,cw,ch,0,0,canvas.width,canvas.height);
 return true;
}
function readLoop(token,video,detector){
 var canvas=document.createElement('canvas'),confirm=makeConfirmer(),failures=0;
 async function step(){
  if(token!==scanToken||!$('scanDialog').open)return;
  try{
   if(!document.hidden&&!unknownCode&&frameCrop(video,canvas)){
    var found=await detector.detect(canvas);failures=0;
    if(token!==scanToken)return;
    var value=found.length?confirm(cleanBarcode(found[0].rawValue),Date.now()):null;
    if(value){flashFrame();handleScan(value)}
   }
  }catch(e){if(++failures>20){$('scanHint').textContent=cameraError(new Error('lib'));$('scanRetry').hidden=false;detectorPromise=null;return}}
  setTimeout(step,SCAN_EVERY);
 }
 step();
}
function flashFrame(){var f=$('scanView').querySelector('.scan-frame');if(!f)return;f.classList.remove('hit');void f.offsetWidth;f.classList.add('hit')}
function scanNote(text,warn){var e=$('scanLast');e.textContent=text;e.className='scan-last'+(warn?' warn':'');unknownCode='';$('scanUnknown').hidden=true}
// Código que no está en el inventario: se ofrece crearlo.
function offerCreate(v){
 scanNote('El código '+v+' no está en tu inventario.',true);
 unknownCode=v;$('scanUnknown').hidden=false;$('scanCreate').focus();
}
function createFromScan(){
 var v=unknownCode;if(!v)return;closeScanner();openProduct();$('fBar').value=v;say('m1','Código nuevo: completa los datos para registrarlo.');$('fName').focus();
}
function handleScan(v){
 if(scanMode==='product'){feedback(true);closeScanner();applyBarcodeToForm(v);return}
 var p=byScan(v);
 if(!p){feedback(false);offerCreate(v);return}
 if(scanMode==='inventory'){feedback(true);closeScanner();inventoryScan(v,false);return}
 saleScan(p,false);
}
function bindScanner(){
 $('scanBar').onclick=function(){openScanner('product')};$('scanInventory').onclick=function(){openScanner('inventory')};$('scanSale').onclick=function(){openScanner('sale')};$('scanDash').onclick=function(){openScanner('inventory')};
 $('closeScan').onclick=$('scanDone').onclick=closeScanner;
 $('scanDialog').addEventListener('close',function(){scanToken++;unknownCode='';stopCamera()});
 $('scanManualForm').onsubmit=function(e){e.preventDefault();var v=cleanBarcode($('scanManual').value);if(!v)return;$('scanManual').value='';scanNote('');handleScan(v)};
 $('scanRetry').onclick=startCamera;
 $('scanCreate').onclick=createFromScan;$('scanSkip').onclick=function(){scanNote('')};
 $('scanSwitch').onclick=function(){var current=camStream&&camStream.getVideoTracks()[0].getSettings().deviceId,i=camDevices.findIndex(function(d){return d.deviceId===current});camIndex=(Math.max(i,0)+1)%camDevices.length;startCamera()};
 $('scanTorch').onclick=function(){if(!camStream)return;var b=this;torchOn=!torchOn;camStream.getVideoTracks()[0].applyConstraints({advanced:[{torch:torchOn}]}).then(function(){b.setAttribute('aria-pressed',String(torchOn))},function(){torchOn=false;toast('No se pudo encender la linterna.')})};
 // La cámara se apaga al salir de la app y vuelve al regresar.
 document.addEventListener('visibilitychange',function(){if(!$('scanDialog').open)return;if(document.hidden){scanToken++;stopCamera()}else startCamera()});
}
