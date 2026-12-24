'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "4a824ced419a13c0a9a7f0960e8f315ab4288c640b26e16c48dbe5ded830c4a5",
  "app.webmanifest": "8cb1c0f9bae6ac368d312d474edd026ef88462dd2d1c2ea2f0799d0b07c41196",
  "calculation.js": "4e6e1dbb84fb096fba2d1705dc65ade9b0d927f10b95701ebe8e93fe5b31f3fd",
  "delivery.js": "711f9babc42b6f9dd2ad0c853438239ca9e745fcf48f9a37ee6a2cde29bda145",
  "engine.js": "b9ffec56603d1d47e7f02a78089ed80f8e859f20aa19705be1b7abbc7cc11b06",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "2b9808e91984e487795e18442be1cea445170b706d6839a90ce603d5badf2f1e",
  "local.js": "3488a1211d9418f0e4c6b56312c63323430f4e58ee164c414f9f6e4a29e4c498",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "outputs.js": "4b2ed81ed37092aede856a64814ac30820f5dbe54e2248a16b14c0b27565888e",
  "photos.js": "f70c99c8c9037b709736ab5713277415d8a2721f5bc053dd9f358be0aa7a47b0",
  "rooms.css": "66892c9742a716884921964ea5da87749d49cdccc07a35c05aed3aee7ca699e4",
  "rooms.js": "534a20df8ddca7b1b9ae7cbfa6bb3d9c6021b8781fc896ad2d9088677a845dc6",
  "sources.js": "0e7de37c7ff0b74fb0fd57648d3cb523ee8d17114d6ea59b9e3387c46fe4f7bc",
  "valuation.js": "0bbaf122f5d5b3f3deea1716b40fa80397237ccfabdfd4c69b2a7fd5790235ab",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902",
  "workshop.js": "f90efd1670c57d057c16e00cd4941b083c75201407b4f36aba7e1181fd522c70"
};
const scope=self.registration.scope;
const prefix='freiraum-40r2-beta:'+scope+':';
const cacheName=prefix+'8bd1d604a37888d2';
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
