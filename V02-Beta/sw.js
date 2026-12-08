'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "5d9396915413306c229ef7cf8249ba8f5b1a46280d4346128342c143c85c223a",
  "app.webmanifest": "b237b0df15f7397aee4e65edafc1c2a5244a69a610b11816501e26456ee6b760",
  "engine.js": "84ebb28c557dd09500ed3111a4e0de9150f199a771f29694aa499eef14351812",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "2085ed873dc42ed2771986b8b3bae3a2fc94ac7dff08c0fd98dd9850d8c63ac4",
  "legacy.js": "c1c4253e88712d9d3917f8bbd8e2950d5f3b3865cd31854cb6ec12196355f060",
  "local.js": "cd44ecb65f53dbe2a9781f87f72b83e86214dc2d29040949a142d1475024d76d",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "transfer.js": "aa9c5fd1b648e279109864cde53dfd30b3cac7eee0c0ea24ae28f340d7f4e958",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902"
};
const scope=self.registration.scope;
const prefix='freiraum-03:'+scope+':';
const cacheName=prefix+'f01fb0894409a9bb';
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
  if(e.data!=='check-03'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-03');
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
