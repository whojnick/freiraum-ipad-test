'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "34398df41e8d56132487e40cb44102102299c3b62ca8507294bfa5c48ab43837",
  "app.webmanifest": "6ff35f0a964796c5790757e45046204eefa0ec38ed875a1e694b8897df63acd2",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "b3b5a93ab61eadeb5b9d7e9de14b9f2d2a8c73ca4d8fb83982e3b146b66a63d9",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "style.css": "ed674fef1a1f709ae30a8b692e3f93082798af4ce80caa92858a0139fb187c2a"
};
const scope=self.registration.scope;
const prefix='freiraum-01:'+scope+':';
const cacheName=prefix+'34398df41e8d-b3b5a93a';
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
  if(e.data!=='check-01'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-01');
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
