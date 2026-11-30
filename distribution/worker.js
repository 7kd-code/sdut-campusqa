const prefix='campusqa:'+self.registration.scope+':';
const cacheName=prefix+'__REVISION__';
const assets=__ASSETS__.map(path=>new URL(path,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  const target=url.href===self.registration.scope?assets[0]:url.href;
  if(!assets.includes(target))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    return await cache.match(target)||fetch(event.request);
  })());
});
