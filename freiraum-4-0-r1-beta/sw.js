'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "eb2703a6e69b5e499fbc427482cf99686384c688405e26babcc5f53e1db181c2",
  "app.webmanifest": "ddfdf1a13bc09f9ce36226d9d960f6ae54d01ab8d5e31d3c5a9033ac2ecda33a",
  "calculation.js": "24be6be68b6729f83849c0c21836a79a02be0fed3e596c1bfbc97feee87c3068",
  "delivery.js": "ec2660e4fc21816e64cb68c0927933e816febf0ed39129d745f4a1916c5ec190",
  "engine.js": "9587b99937639213164808bf0e5213885f6c31913806d49037d525da931b6781",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "dfbbf0f3bf111a077c6a7e9e3e952ba125c189d00a41be8c9d981d30dbb50bd2",
  "local.js": "2a8abd7a2113be19e3923b5a56b907bea1a6aba39d7dd9b768c8208e013314eb",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "outputs.js": "42328c2268075950dea41aca5d4025e53168608b9490aa7ff1cfe30a46bc0247",
  "photos.js": "dbfcdefab5b613f9951787eae58aabb0607e827568c020345f2e4b7dbb30a6e0",
  "rooms.css": "66892c9742a716884921964ea5da87749d49cdccc07a35c05aed3aee7ca699e4",
  "rooms.js": "a1077371d449733a7ef2fcb7be23aeefb86a731f63032832ba02fb2665d13aca",
  "sources.js": "c6d6c84132fa1349926e614fcdf329510e04ac827de9e328cbb2572391234205",
  "valuation.js": "e109a306e7b06c450a74309c9765ece92c18463b9b7695cfcd4dde2547fe30af",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902",
  "workshop.js": "99e9cefff4ce7117b4add0d14f1629ac4ce141c1e9e9aa7feaab33c8ee5f4bee"
};
const scope=self.registration.scope;
const prefix='freiraum-40r1:'+scope+':';
const cacheName=prefix+'fbebd5221d4a7c45';
async function valid(response,expected){
  if(!response?.ok)return false;
  const bytes=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')===expected;
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const results=await Promise.all(Object.entries(files).map(async([file,hash])=>{
    const url=new URL(file,scope).href,r=await fetch(url,{cache:'reload'});
    if(!await valid(r.clone(),hash))throw Error('Unvollständige Programmdatei');
    return [url,r];
  }));
  const cache=await caches.open(cacheName);
  await Promise.all(results.map(([url,r])=>cache.put(url,r)));
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('message',e=>{
  if(e.data!=='check-40r1'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-40r1');
    }catch{e.ports[0].postMessage('incomplete');}
  })());
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);url.search='';url.hash='';
  const file=url.href===scope?'index.html':Object.keys(files).find(key=>new URL(key,scope).href===url.href);
  if(file)e.respondWith((async()=>{
    const c=await caches.open(cacheName),key=new URL(file,scope),hit=await c.match(key);
    if(hit)return hit;
    const r=await fetch(key,{cache:'reload'});
    if(!await valid(r.clone(),files[file]))return Response.error();
    await c.put(key,r.clone());return r;
  })());
});
