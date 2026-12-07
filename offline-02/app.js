'use strict';
const $ = id => document.getElementById(id);
const directory = new URL('./', location.href).pathname;
const articles = [...$('article').options].map(option => option.value);
const legacySample = {format:'freiraum-offline-01', version:1, customer:'Musteratelier Farn', offer:'TEST-01', title:'Musterbank im Wintergarten', positions:[]};
const sample = {...legacySample, format:'freiraum-offline-02',version:2,plans:{}};
let db, current, slot='main', editing=null, dirty=false, busy=false;
const note = message => $('message').textContent = message;
function validateLegacy(data) {
  function reject(){throw Error('Sicherung oder Aufmaß ungültig. Format, Artikel, Maße und Reihenfolge prüfen.');}
  const keys=(record,names)=>record && Object.keys(record).sort().join('|')===names.sort().join('|');
  if(!keys(data,Object.keys(legacySample)) || Object.keys(legacySample).some(k=>k!=='positions' && data[k]!==legacySample[k]) ||
    !Array.isArray(data.positions) || data.positions.length>1000) reject();
  const ids=new Set();
  data.positions.forEach((p,i)=>{
    if(!keys(p,['id','seq','label','qty','length','width','rotate','article']) ||
      typeof p.id!=='string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(p.id) || ids.has(p.id.toLowerCase()) ||
      p.seq!==i+1 || typeof p.label!=='string' || !p.label.trim() || p.label.length>100 ||
      !Number.isInteger(p.qty) || p.qty<1 || p.qty>999 || typeof p.rotate!=='boolean' || !articles.includes(p.article) ||
      ![p.length,p.width].every(n=>Number.isFinite(n)&&n>0&&n<=10000&&Number(n.toFixed(2))===n)) reject();
    ids.add(p.id.toLowerCase());
  });
}
function openDB(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('Freiraum Offline 02 '+directory,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('offers');
    req.onerror=()=>reject(Error('Lokaler Speicher ist nicht verfügbar.'));
    req.onsuccess=()=>resolve(req.result);
  });
}
// Read and compare the revision inside the same transaction that writes the complete offer.
function record(next) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('offers', next?'readwrite':'readonly');
    const store=tx.objectStore('offers'), read=store.get(slot);
    let result,reason;
    read.onsuccess=()=>{
      result=read.result || null;
      try{
        if(result)validate(result.data);
        if(next){
          if((current?.revision??0)!==(result?.revision??0))throw Error('Bestand inzwischen geändert. Eigene Eingaben notieren und Seite neu öffnen.');
          validate(next);
          result={revision:(result?.revision??0)+1,data:next};
          store.put(result,slot);
        }
      }catch(error){reason=error;tx.abort();}
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(reason||Error('Speichern oder Lesen fehlgeschlagen. Speicherplatz prüfen. Der letzte vollständige Stand bleibt erhalten.'));
  });
}
function render(){
  closeCut();
  $('empty').hidden=!!current;$('seed').hidden=!!current;$('work').hidden=!current;
  $('seed').disabled=false;$('load').disabled=false;$('backup').disabled=!current;
  $('list').replaceChildren();
  for(const p of current?.data.positions||[]){
    const li=document.createElement('li'),b=document.createElement('button');
    b.textContent=p.label+' · '+p.qty+' Stück · '+p.length+' × '+p.width+' cm · '+(p.rotate?'drehbar':'Drehung gesperrt');
    b.onclick=()=>openEditor(p);li.append(b);$('list').append(li);
  }
}
function discard(){return !dirty || confirm('Ungespeicherte Eingaben verwerfen?');}
function closeEditor(){dirty=false;editing=null;$('editor').hidden=true;}
function openEditor(p){
  if(busy||!discard())return;
  editing=p?.id||null;dirty=false;
  $('heading').textContent=p?'Position '+p.seq+' bearbeiten':'Neue Position';
  for(const k of ['label','length','width','qty','article'])$(k).value=p?.[k]??({qty:1,article:articles[0]}[k]??'');
  closeCut();
  for(const key of cutFields)$(key).value=p?.[key]??'';
  $('rotate').checked=p?.rotate??true;$('editor').hidden=false;$('label').focus();note('');
}
async function run(fn){
  if(busy)return;busy=true;document.querySelector('main').inert=true;
  try{await fn();}catch(e){note(e.message||'Aktion fehlgeschlagen.');}
  finally{busy=false;document.querySelector('main').inert=false;}
}
$('slot').onchange=()=>run(async()=>{
  const selected=$('slot').value;
  if(!discard()){$('slot').value=slot;return;}
  const old=slot;slot=selected;
  try{const value=await record();current=value;}catch(e){slot=old;$('slot').value=old;throw e;}
  closeEditor();render();note('');
});
$('seed').onclick=()=>run(async()=>{current=await record(structuredClone(sample));render();note('Musterangebot gespeichert.');});
$('add').onclick=()=>openEditor(null);
$('cancel').onclick=()=>{if(discard())closeEditor();};
$('editor').oninput=()=>{dirty=true;};
$('editor').onsubmit=e=>{e.preventDefault();run(async()=>{
  const data=structuredClone(current.data),old=data.positions.find(p=>p.id===editing);
  const position=old||{id:crypto.randomUUID(),seq:data.positions.length+1};
  const cm=id=>{
    const v=$(id).value.trim();
    if(!/^\d+(?:[.,]\d{1,2})?$/.test(v))throw Error('Maße in cm mit höchstens zwei Nachkommastellen eingeben.');
    return Number(v.replace(',','.'));
  };
  Object.assign(position,{label:$('label').value.trim(),qty:Number($('qty').value),length:cm('length'),width:cm('width'),article:$('article').value,rotate:$('rotate').checked});
  for(const key of cutFields)position[key]=$(key).value.trim()===''?null:cm(key);
  if(!old)data.positions.push(position);
  const oldPosition=current.data.positions.find(p=>p.id===position.id);
  if(!oldPosition || JSON.stringify(oldPosition)!==JSON.stringify(position)){
    delete data.plans[bahn(position)];
    if(oldPosition)delete data.plans[bahn(oldPosition)];
  }
  current=await record(data);closeEditor();render();note('Position lokal gespeichert.');
});};
$('backup').onclick=()=>run(async()=>{
  if(dirty)throw Error('Position vor dem Sichern speichern oder verwerfen.');
  current=await record();render();
  const blob=new Blob([JSON.stringify(current.data,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='Freiraum-02-'+slot+'-Stand-'+current.revision+'.json';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);note('Sicherungsdatei in „Dateien“ ablegen und dort prüfen.');
});
$('load').onclick=()=>{if(current){note('Konflikt: Dieser Bestand ist belegt. Einen leeren Testbestand auswählen.');return;}$('file').click();};
$('file').onchange=()=>run(async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  if(current)throw Error('Dieser Bestand ist belegt.');
  if(file.size>2000000)throw Error('Sicherungsdatei zu groß.');
  let data;try{data=JSON.parse(await file.text());}catch{throw Error('Keine gültige JSON-Sicherung.');}
  const migrated=data?.format===legacySample.format;
  if(migrated){
    validateLegacy(data);
    data={...data,format:sample.format,version:2,plans:{},positions:data.positions.map(p=>({...p,plate:null,foam:null,extra:null,roll:null}))};
  }
  validate(data);await verifyImportedPlans(data);current=await record(data);render();note(migrated?'01-Sicherung übernommen. Zuschnittmaße je Position ergänzen.':'Sicherung wiederhergestellt.');
});
async function checkOffline(){
  $('ready').textContent='Offline-Verfügbarkeit wird geprüft …';
  try{
    await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)throw Error();
    const channel=new MessageChannel();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{channel.port1.close();reject(Error());},12000);
      channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();e.data==='ready-02'?resolve():reject(Error());};
      navigator.serviceWorker.controller.postMessage('check-02',[channel.port2]);
    });
    await record();$('ready').textContent='Offline bereit';
  }catch{$('ready').textContent='Offline-Bereitschaft offen · online erneut öffnen';}
}
(async()=>{
  try{db=await openDB();current=await record();render();
    navigator.serviceWorker?.addEventListener('controllerchange',checkOffline);
    window.addEventListener('pageshow',checkOffline);await checkOffline();
  }catch{note('Lokaler Testbestand kann nicht geöffnet werden. Browserspeicher prüfen.');}
})();
