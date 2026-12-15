'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "7405e553bb7f630c061aade914c7dedac2af122880bf9dff5a3406ad9a7b2a04",
  "app.webmanifest": "1f4c2b4db7e71c458a6b56669c87cbd26da50069268955aa5c874df13c3887bf",
  "calculation.js": "b2c41955f54343783a179eb722061f1936b7d946dbf8a0f97b7ad8492e4b0e89",
  "delivery.js": "0ceeb6d4fab815fab8a53a7c32d010d61dd13d1d977e9c4521afe32efddf2eec",
  "engine.js": "133caa9e5bbca27fc2cdea0c9083e27073a3644bc9d99b4e57b4b37ad6b08caa",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "3bc528009d1780dae520409ddf97ba059c4543a2da02028bc22c065196ab5314",
  "local.js": "f52b745f2206f6f5dfd7d54c2c5b75c06d884480388c78f38f748b815cbe5b59",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "outputs.js": "1a18da7cbdaf1108e16c3deeac783c065db21b02c9c915812abcb5189d6b1130",
  "photos.js": "1b017bcc22e3014aca4595a2cfd40a1c24f540454129caa5691af5aaeff74b55",
  "sources.js": "8b5fa7913e8a98e74ddd6638e833edebaa25d9f0af0da44b6ab86388ec5731d1",
  "valuation.js": "e804d8b2d8f91a3724196abe449cd6fa2f2746244983ae1746f98bf97fae333a",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902",
  "workshop.js": "3b7753d9029e21be158f0acc8822df75704c0bb48f848e9e867f33190a7220c4"
};
const scope=self.registration.scope;
const prefix='freiraum-25beta-r2:'+scope+':';
const cacheName=prefix+'31e4ad793beaf3fe';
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
  if(e.data!=='check-25r2'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-25r2');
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
