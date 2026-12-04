/* Punto Audio: caché de la app para trabajar sin internet. Nunca guarda respuestas de Supabase.
   Al publicar cambios, sube el número de VERSION. */
var VERSION='pa-26';
var FILES=['./','index.html','styles.css','app.js','escaner.js','protecciones.js','negocio.js','sync.js','theme.js','manifest.webmanifest','vendor/supabase.js','vendor/barcode-detector.js','vendor/zxing_reader.wasm','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png','assets/marca.webp'];

self.addEventListener('install',function(e){
 e.waitUntil(caches.open(VERSION).then(function(c){
  return c.addAll(FILES.map(function(f){return new Request(f,{cache:'reload'})}));
 }).then(function(){return self.skipWaiting()}));
});
self.addEventListener('activate',function(e){
 e.waitUntil(caches.keys().then(function(keys){
  return Promise.all(keys.filter(function(n){return n!==VERSION&&/^(inventario-v|pa-)\d+$/.test(n)}).map(function(n){return caches.delete(n)}));
 }).then(function(){return self.clients.claim()}));
});
// Primero la red (con límite de 3 s) y, si no responde, la copia guardada.
self.addEventListener('fetch',function(e){
 var req=e.request;
 if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;
 e.respondWith(caches.open(VERSION).then(function(cache){
  var network=fetch(req,{cache:'no-cache'}).then(function(r){if(r.ok)cache.put(req,r.clone());return r});
  e.waitUntil(network.catch(function(){}));
  function saved(){return cache.match(req,{ignoreSearch:true}).then(function(m){return m||(req.mode==='navigate'?cache.match('index.html'):undefined)})}
  return new Promise(function(resolve){
   var done=false;
   function answer(r){if(!done){done=true;resolve(r)}}
   var timer=setTimeout(function(){saved().then(function(m){if(m)answer(m)})},3000);
   network.then(function(r){clearTimeout(timer);answer(r)},function(){clearTimeout(timer);saved().then(function(m){answer(m||Response.error())})});
  });
 }));
});
