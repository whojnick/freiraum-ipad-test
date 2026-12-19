'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "ec6b112b0cd9b7ec4791bd39725da2d38478ea9693b543794294decfbea5c5eb",
  "app.webmanifest": "f95f1d9bad1d27f7ce87c16041a09a11dd73258dc375bc28a7cab36ccaa6abe8",
  "calculation.js": "b2c41955f54343783a179eb722061f1936b7d946dbf8a0f97b7ad8492e4b0e89",
  "delivery.js": "3c8423809f9b79912a46f79914e878b80c604e983780346aa492df53aaf8098e",
  "engine.js": "133caa9e5bbca27fc2cdea0c9083e27073a3644bc9d99b4e57b4b37ad6b08caa",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "4a5f8a97928f1d5700ec396574a670c4a7b57260e4856c1c0571109bbafd4e4d",
  "local.js": "accf3a067ad0ed3502e0ddde5fe4d9ae3e9508befc2f2ad5ba13cc043baeaeb4",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "outputs.js": "367d3bce800fd0fe94114567abab9a2bec737d2b515e9b97fc340813961b9c68",
  "photos.js": "8f0caf1a4ca90e8e672ecd9b88f20e1c82655b3b5d2ff9a282418ab78c8fe055",
  "rooms.css": "52194e61534fa4a0004c365db4a9862e9f6937a02627c742c577888497f3bf79",
  "rooms.js": "6dfd2557d3705664860eeb20929e1850b7799a8d55592e8fbcf5d756dc8ef3e5",
  "sources.js": "f4c96aa8a220d32c7912281cd91af868398246254e81e8aa43a215c7d49072b8",
  "valuation.js": "e804d8b2d8f91a3724196abe449cd6fa2f2746244983ae1746f98bf97fae333a",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902",
  "workshop.js": "2ea23bf487fa7b94ccb1fe880fe9a4d48b4cd8a523881f825b95afe0f0402f39"
};
const scope=self.registration.scope;
const prefix='freiraum-30beta-r1:'+scope+':';
const cacheName=prefix+'100c79cddd77e1de';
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
  if(e.data!=='check-30r1'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-30r1');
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
