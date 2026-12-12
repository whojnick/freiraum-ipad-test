'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "55a3d017de90129ed51abf5537baadf7a4393b8d87c76b04c348ad817ccb39c0",
  "app.webmanifest": "5556a12fdaf6f20f1679fd3cdd5c3699f6f4732fe157208301ae70f173bae3d9",
  "engine.js": "37a135276cd4ce14c5cd1b55e435ff378af5a897d798eaa9296ae2e33b6c978b",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "9719c732baf6420c812622f50e631f130eef863d05a3df29502c2345a0f3e633",
  "local.js": "63c8bc77ddc092b7c5910e1982a3d69480eba6fab3af780a500b7e1a77886483",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "sources.js": "e5a1e3c9866e6a9ae81d72473447e5881e4ec87df3b0925a62e753c059121a0b",
  "valuation.js": "6a9930fc83c826d0bc0ce1fe20761efafe8fbabecf77ee4041b2b3bbd8a48827",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902"
};
const scope=self.registration.scope;
const prefix='freiraum-20r2:'+scope+':';
const cacheName=prefix+'c4384fbf61dbc78c';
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
  if(e.data!=='check-20'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-20');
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
