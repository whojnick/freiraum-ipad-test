'use strict';
// A new release gets a separate cache. Activation waits for earlier windows to close.
const files={
  "app.js": "b67eb6e95a3079b1b6ba46f2322fdf2ad336b7610692478acd9b50bec8256957",
  "app.webmanifest": "7b0a1154baa0f1e0b390ad1808f039dcaa82af9205deb50a99b30f7e817acc13",
  "calculation.js": "2e4035b009b4090d88a027a3841190527318c9e94a43fdf62201dbea79fe983c",
  "delivery.js": "cb921cf34bea6f53a697605d78053ad24c275742f78e27e418032de5a53143b1",
  "engine.js": "4bc89b1cca5be784bee0fa9db20b5df6e5bab19e5c08d2174bb02c4792104516",
  "icon192.png": "1b6a4c2eb21099a5eabe581c0989fcec059ba579daf3124218fb1f46e83842ef",
  "icon512.png": "007b12f2f6a188aba0fa5e3db22b953acd084f615f07159483143d94049e8866",
  "index.html": "8262c609175d09e94438bfca5d8f2fba266170a2193689f46d6673ec27c2f8c6",
  "local.js": "5bed8e394925b584fb58011dbf147f6c77a180f008da58eff3d081f27f34c15b",
  "logo.png": "49d25b0367f586139698fdd7d562574d65ce40795e25e279e0bc75fe90abb5b3",
  "outputs.js": "4cd5fdfa8adabf3759f21e79e4291937d96bb7101f936e2ab5423ef5eabde5db",
  "photos.js": "254c9368faf5e493dedd69d97a8219066cc0556fe31e0f12d084354c78b30017",
  "rooms.css": "66892c9742a716884921964ea5da87749d49cdccc07a35c05aed3aee7ca699e4",
  "rooms.js": "a1077371d449733a7ef2fcb7be23aeefb86a731f63032832ba02fb2665d13aca",
  "sources.js": "616c362bdf227451b9d6ee291f2c16d6babe9f6426d7d637a5a7d325d7c37b51",
  "valuation.js": "f9d3c11bc1d915a55d79f9d50dad63c689c78de0a055ed05c3aeabb2bd111f64",
  "worker.js": "c43856cbc767135b3fa1ea3ff4e2160358d7be57ee8a91ff3ffcf3749f42d902",
  "workshop.js": "8368f416ea2f72909b79d8d2f51214400af37035cd24aba655ae612e91fcae62"
};
const scope=self.registration.scope;
const prefix='freiraum-35r3:'+scope+':';
const cacheName=prefix+'103973ebc716df89';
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
  if(e.data!=='check-35r3'||!e.ports[0])return;
  e.waitUntil((async()=>{
    try{const c=await caches.open(cacheName);
      for(const [file,hash] of Object.entries(files))
        if(!await valid(await c.match(new URL(file,scope)),hash))throw Error();
      e.ports[0].postMessage('ready-35r3');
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
