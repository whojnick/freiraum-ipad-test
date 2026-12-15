'use strict';
const kinds=['fabric','foam','work'];
const dictionary=x=>x!==null && typeof x==='object' && !Array.isArray(x);
async function digest(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function unpack(text){
  return JSON.parse(text,(key,value)=>{
    must(!['constructor','prototype','__proto__'].includes(key),'Ungültiger Dateischlüssel.');
    return value;
  });
}
function validateSettings(settings){
  must(settings && Number.isInteger(settings.variant_limit)&&settings.variant_limit>=1&&settings.variant_limit<=10,'Variantenanzahl bitte prüfen.');
  must(Number.isFinite(settings.vlies_waste)&&settings.vlies_waste>=0&&settings.vlies_waste<=1000,'Vliesverschnitt bitte prüfen.');
  must(['fabrics','foam_articles','pauschalen'].every(k=>Array.isArray(settings[k])),'Einstellungen unvollständig.');
}
function validateBook(book){
  const {kind,version,source,records,sheets}=book;
  must(kinds.includes(kind)&&new RegExp('^'+kind+'-[a-f0-9]{64}$').test(version)&&source===SOURCE_NAMES[kind],'Quellenkennung oder Herkunft ungültig.');
  must(Array.isArray(records)&&records.length>0&&dictionary(sheets),'Quelle unvollständig.');
  const sheetNames=kind==='fabric'?['Lieferanten']:kind==='foam'?['Tabelle1']:['Stundensätze','Platten','Pauschalen','Zusätze'];
  must(sheetNames.every(sheet=>Array.isArray(sheets[sheet])&&sheets[sheet].length),'Pflichtblatt fehlt.');
  must(records.every(r=>typeof r.name==='string'&&r.name.trim()),'Artikel- oder Leistungsname fehlt.');
  if(kind==='work'){
    must(records.every(r=>sheetNames.includes(r.sheet)&&decimal(r.value)),'Arbeitswert fehlt.');
    must(sheetNames.every(sheet=>records.some(r=>r.sheet===sheet)),'Arbeitsquelle unvollständig.');
    const limits=records.filter(r=>r.sheet==='Platten').map(r=>r.limit);
    must(limits.length===4 && limits.filter(n=>n===null).length===1 && limits.filter(n=>Number.isFinite(n)&&n>0).length===3 && new Set(limits).size===4,'Plattenklassen ungültig.');
    must(['facharbeiter','facharbeiter regie'].every(name=>records.some(r=>r.sheet==='Stundensätze'&&r.name.toLowerCase()===name)),'Stundensatz fehlt.');
  }else{
    must(new Set(records.map(r=>r.id)).size===records.length&&records.every(r=>typeof r.id==='string'&&r.id.startsWith(version+':')),'Artikelkennungen ungültig.');
    if(kind==='fabric')must(records.every(r=>Object.hasOwn(r,'gross_vk')&&Object.hasOwn(r,'raw_kett')&&Object.hasOwn(r,'raw_schuss')&&(r.width===null||Number.isFinite(r.width)&&r.width>0&&r.width<=1000)),'Stoffdaten unvollständig.');
    else must(Object.hasOwn(book,'fleece')&&records.every(r=>dictionary(r.raw)&&Object.hasOwn(r.raw,'cmVK')),'Schaum- oder Vliesdaten fehlen.');
  }
}
async function decodePackage(file){
  must(file?.format==='freiraum-katalog-2'&&typeof file.payload==='string'&&await digest(file.payload)===file.sha256,'Das Quellenpaket ist unvollständig oder beschädigt.');
  const book=unpack(file.payload);
  validateBook(book);
  return book;
}
function validateOrderSources(order,state){
  validateSettings(order.settings);
  const refs=order.catalog_versions??{};
  must(dictionary(refs)&&Object.entries(refs).every(([kind,id])=>kinds.includes(kind)&&state.books[id]?.kind===kind),'Quellenstand des Angebots fehlt.');
  must(/^\d+(?:\.\d{1,2})?$/.test(order.discount??'0'),'Rabatt in Euro und Cent eingeben.');
  const servicesFor=id=>(state.books[id]?.records??[]).filter(r=>['Pauschalen','Zusätze'].includes(r.sheet));
  if(order.extra_work_version)must(!refs.work&&state.books[order.extra_work_version]?.kind==='work','Arbeitsquelle ungültig.');
  for(const [entries,id] of [[order.extras,refs.work],[order.extra_work_items,order.extra_work_version]]){
    for(const [key,row] of Object.entries(entries??{})){
      must(/^(0|[1-9]\d*)$/.test(key)&&Number(key)<(id?servicesFor(id).length:order.settings.pauschalen.length)&&typeof row.selected==='boolean','Auftragsextra ungültig.');
    }
  }
  must(Array.isArray(order.items)&&order.items.length<=1000,'Aufmaßliste ungültig.');
  for(const p of order.items){
    const area=order.work_areas.find(a=>a.id===p.area_id);
    must(area?.category==='Polsterungen'&&area.subcategory==='Sitzplatte glatt','Arbeitsbereich der Position prüfen.');
    if(p.fabric?.mode==='new'&&p.fabric.id&&order.catalog_versions){
      const row=state.books[refs.fabric]?.records.find(r=>r.id===p.fabric.id);
      must(row && p.fabric.gross_vk===row.gross_vk,'Stoff oder Preis gehört nicht zum Angebotsstand.');
    }
    if(p.foam_article&&order.catalog_versions)must(state.books[refs.foam]?.records.some(r=>r.id===p.foam_article),'Schaumqualität gehört nicht zum Angebotsstand.');
    const pick=p.position_services;
    if(pick){
      const available=servicesFor(pick.version);
      // r3 binds each position's extras to the work catalog selected at entry.
      must(state.books[pick.version]?.kind==='work','Arbeitsquelle der Position fehlt.');
      must(Array.isArray(pick.indices)&&new Set(pick.indices).size===pick.indices.length&&
        pick.indices.every(i=>Number.isInteger(i)&&i>=0&&i<available.length),'Positionsextras ungültig.');
    }
  }
}
function validateArchive(state){
  validateSettings(state.settings);
  must((state.importlog??[]).every(row=>kinds.includes(row.kind)&&validTime(row.stamp)&&typeof row.result==='string'),'Importprotokoll ungültig.');
  must(dictionary(state.books)&&dictionary(state.active)&&Array.isArray(state.history),'Sicherung unvollständig.');
  for(const [id,book] of Object.entries(state.books)){validateBook(book);must(id===book.version,'Quellenverweis ungültig.');}
  for(const [kind,id] of Object.entries(state.active))must(kinds.includes(kind)&&state.books[id]?.kind===kind,'Aktive Quelle fehlt.');
  const grouped=new Map();
  for(const o of state.history){
    orderOK(o,state);
    const prior=grouped.get(o.id);
    must(o.revision===(prior?.revision??0)+1&&state.customers.some(c=>c.id===o.customer_id),'Angebotshistorie unvollständig.');
    must(JSON.stringify(o.valuation)===JSON.stringify(valueOrder(o,state.books)),'Bewertung der Revision stimmt nicht mit dem Quellenstand überein.');
    grouped.set(o.id,o);
  }
  must(grouped.size===state.orders.length&&state.orders.every(o=>JSON.stringify(o)===JSON.stringify(grouped.get(o.id))),'Aktuelles Angebot und Historie weichen voneinander ab.');
}
function solveForRestore(group){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('./worker.js');
    worker.onmessage=e=>{worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data.result);};
    worker.onerror=()=>{worker.terminate();reject(Error('Zuschnitt konnte nicht geprüft werden.'));};
    worker.postMessage({key:Freiraum.planKey(group),group});
  });
}
async function checkSavedPlans(state){
  const checked=new Set();
  for(const o of state.history){
    for(const g of Freiraum.groupFabrics(o.items,new Set([...Object.keys(o.cut_choices),...Object.keys(o.fabric_overrides)]))){
      const choice=o.cut_choices[g.key];
      // Windows retains obsolete choices as visibly stale when dimensions change.
      if(!choice||choice.input_key!==Freiraum.planKey(g))continue;
      const key=JSON.stringify([choice,g.key,o.fabric_overrides[g.key]]);
      if(checked.has(key))continue;
      checked.add(key);
      const r=await solveForRestore(g),v=r.variants?.find(v=>v.canonical===choice.canonical);
      must(v&&v.id===choice.id&&(g.fabric.mode==='provided'||Freiraum.quantities(g,v,o.fabric_overrides[g.key]).valid),'Zuschnittwahl oder Bestelllänge ist ungültig.');
    }
  }
}
function importDetails(kind,id){
  if(!id)return null;
  for(const row of S.sources.log){
    if(row.kind!==kind)continue;
    if(row.version===id&&row.filename&&row.activated)return row;
    // Original 2.0 only logged the file name and the last twelve hash digits.
    const old=/^(.+) · (Übernommen|Bereits aktuell) · ([a-f0-9]{12})$/.exec(row.result);
    if(!row.version&&old&&old[2]==='Übernommen'&&id.endsWith(old[3]))return {filename:old[1],stamp:row.stamp};
  }
  return null;
}
function sourceControls(){
  const sources=kinds.map(kind=>{
    const id=S.sources.versions[kind];
    const entry=importDetails(kind,id);
    const file=entry?.filename||'nicht verfügbar';
    const imported=entry?new Date(entry.stamp).toLocaleDateString('de-AT',{timeZone:'Europe/Vienna'}):'nicht verfügbar';
    return `<section class="source-entry">
      <h4>${esc(SOURCE_NAMES[kind])}</h4>
      <div>Aktive Datei <b>${esc(file)}</b> · Übernommen am ${esc(imported)}</div>
      <div class="smalltext">${id?'Aktiver Stand '+esc(id.slice(-12)):'Noch kein Quellenstand'}</div>
      <input hidden type="file" id="import_${kind}" data-source="${kind}" accept="${desktop?'.xlsx,.json':'.json'}">
      <button type="button" data-import="${kind}">Quelle importieren / aktualisieren</button>
      ${desktop&&id?`<button type="button" data-package="${kind}">Quelldaten für Tablet bereitstellen</button>`:''}
      <div role="status" id="status_${kind}"></div>
    </section>`;
  }).join('');
  return `<h3>Artikelquellen</h3>
    <p>${desktop?'Excel-Datei oder Quellenpaket z. B. im Dropbox-Ordner „Quelldaten“ auswählen. Die Datei für das Tablet bitte dort ablegen.':'Quellenpaket über „Dateien“ aus Dropbox oder vom Gerät auswählen.'} Neue Angebote verwenden die aktiven Quellenstände.</p>
    ${sources}
    ${S.sources.log.length?'<details><summary>Importverlauf</summary>'+importHistory()+'</details>':''}
    ${S.order?'':backupControls()}`;
}
let restoreJob=null;
const directoryAvailable=()=>desktop&&typeof window.showDirectoryPicker==='function';
function backupControls(){
  restoreJob=null;
  return `<h3>Datensicherung</h3>
    <p>Als Ablage eignet sich z. B. der Dropbox-Ordner „Datensicherungen“. Die Sicherung umfasst Kunden, Angebote, Historie, Quellen, Fotos und Papierkorb.</p>
    <div class="file-actions">
      <button type="button" id="export2">Sicherung erstellen</button>
      <button type="button" id="chooseBackup">Sicherung wiederherstellen</button>
    </div>
    <input hidden type="file" id="restore2" accept=".json,application/json">
    <input hidden type="file" id="checkBackup" accept=".json,application/json">
    <div id="backupChoice"></div>
    <div id="backupFeedback" role="status"></div>
    <div class="file-actions">
      <button type="button" hidden id="prepareBackup">Vorsicherung speichern</button>
      <button type="button" hidden id="verifyBackup">Gespeicherte Vorsicherung prüfen</button>
      <button type="button" hidden id="replaceData">Wiederherstellung bestätigen</button>
      <button type="button" hidden id="cancelBackup">Abbrechen</button>
    </div>`;
}
function reportBackup(message,error=false){
  const box=$('backupFeedback');
  box.textContent=message;
  box.dataset.error=String(error);
  box.scrollIntoView({block:'nearest'});
}
function resetRestore(){
  restoreJob=null;
  $('backupChoice').textContent='';
  for(const id of ['prepareBackup','verifyBackup','replaceData','cancelBackup'])$(id).hidden=true;
}
function fileName(type){
  return 'Freiraum_2_5_Beta_r2_'+type+'_'+iso().replace(/[:.]/g,'-')+'_'+uuid().slice(0,8)+'.json';
}
async function backupFile(data){
  validateState(data);
  await checkSavedPlans(data);
  await verifyPhotos(data);
  const payload=JSON.stringify(data);
  return JSON.stringify({format:'freiraum-sicherung-2-5-beta-r1',payload,sha256:await digest(payload)});
}
async function readBackup(file){
  const backup=unpack(await file.text());
  must(['freiraum-sicherung-2-5-beta-r1','freiraum-sicherung-2-5-beta','freiraum-sicherung-2-r5'].includes(backup.format),'Bitte eine Sicherung aus 2.5 Beta r2, r1, 2.5 Beta oder 2.0 Beta r5 auswählen. Frühere Bestände in der zugehörigen Version öffnen.');
  must(typeof backup.payload==='string'&&await digest(backup.payload)===backup.sha256,
       'Die Sicherung ist unvollständig oder beschädigt.');
  const data=unpack(backup.payload);
  if(backup.format==='freiraum-sicherung-2-5-beta')
    must([...data.orders,...data.history].every(o=>['open','sent','completed'].includes(o.processing_status)),'Unbekannter 2.5-Bearbeitungsstatus.');
  if(backup.format==='freiraum-sicherung-2-r5')
    must([...data.orders,...data.history].every(o=>['open','completed'].includes(o.processing_status)),'Unbekannter r5-Bearbeitungsstatus.');
  validateState(data);
  await checkSavedPlans(data);
  await verifyPhotos(data);
  return data;
}
async function chooseFolder(type){
  if(!directoryAvailable())return null;
  return window.showDirectoryPicker({id:type,mode:'readwrite'});
}
async function writeChecked(folder,name,text){
  try{
    await folder.getFileHandle(name);
    throw Error('Die Datei existiert bereits. Bitte einen anderen Ordner wählen oder erneut starten.');
  }catch(error){
    if(error.name!=='NotFoundError')throw error;
  }
  const handle=await folder.getFileHandle(name,{create:true});
  const stream=await handle.createWritable();
  try{
    await stream.write(text);
    await stream.close();
  }catch(error){
    await stream.abort().catch(()=>{});
    throw error;
  }
  const saved=await handle.getFile();
  must(await saved.text()===text,'Gespeicherte Datei konnte nicht vollständig zurückgelesen werden.');
  return saved;
}
function offerFile(name,text){
  const file=new File([text],name,{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download=name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
async function sendFile(folder,name,text){
  if(folder){
    await writeChecked(folder,name,text);
    return `Gespeichert und geprüft in „${folder.name}“ · ${name}`;
  }
  const file=new File([text],name,{type:'application/json'});
  if(!desktop&&navigator.share&&navigator.canShare?.({files:[file]})&&navigator.userActivation?.isActive){
    try{
      await navigator.share({files:[file]});
      return `${name} · Bitte den Ablageort in „Dateien“ oder Dropbox kontrollieren.`;
    }catch(error){
      if(error.name==='AbortError')throw error;
    }
  }
  offerFile(name,text);
  return `${name} · Download angefordert. In Downloads prüfen und bei Bedarf in den gewünschten Dropbox-Ordner verschieben.`;
}
async function startRestore(file){
  resetRestore();
  reportBackup('Sicherung wird geprüft …');
  const incoming=await readBackup(file);
  const current=await transact();
  const previous=JSON.stringify(current);
  const empty=previous===JSON.stringify(blank());
  const copy=empty?null:await backupFile(current);
  restoreJob={name:file.name,incoming,previous,copy,verified:empty};
  $('backupChoice').textContent=`${file.name} · ${incoming.customers.length} Kunden · ${incoming.orders.length} Angebote · ${incoming.history.length} Revisionen · ${incoming.photos?.length||0} Fotos`;
  $('cancelBackup').hidden=false;
  $('prepareBackup').hidden=empty;
  $('replaceData').hidden=!empty;
  reportBackup(empty?'Der lokale Bestand ist leer. Bitte die Wiederherstellung bestätigen.':
    'Die Vorsicherung des aktuellen Bestands ist vorbereitet. Bitte den Speicherort für die Vorsicherung wählen.');
}
async function savePrevious(){
  const job=restoreJob;
  must(job?.copy,'Bitte die gewünschte Sicherung erneut auswählen.');
  const folder=await chooseFolder('Datensicherungen');
  const name=fileName('Vorsicherung');
  if(folder){
    const saved=await writeChecked(folder,name,job.copy);
    job.handle=await folder.getFileHandle(name);
    await verifyPrevious(saved,folder.name);
  }else{
    const message=await sendFile(null,name,job.copy);
    $('verifyBackup').hidden=false;
    reportBackup(`${message} Diese Datei zur Prüfung erneut auswählen.`);
  }
}
async function verifyPrevious(file,folder){
  const job=restoreJob;
  must(job?.copy&&await file.text()===job.copy,'Bitte die eben erstellte Vorsicherung auswählen. Der Inhalt stimmt nicht überein.');
  const saved=await readBackup(file);
  must(JSON.stringify(saved)===job.previous,'Die Vorsicherung stimmt nicht mit dem bisherigen Bestand überein.');
  job.checkedFile=file;
  job.verified=true;
  job.location=folder?folder+' / '+file.name:file.name;
  $('verifyBackup').hidden=true;
  $('prepareBackup').hidden=true;
  $('replaceData').hidden=false;
  reportBackup('Wiederherstellbare Vorsicherung geprüft · '+job.location);
}
async function replaceData(){
  const job=restoreJob;
  must(job?.verified,'Zuerst die Vorsicherung prüfen.');
  const note=job.copy?'Der aktuelle Bestand wird vollständig ersetzt. Vorsicherung: '+job.location:'Der lokale Bestand ist leer.';
  if(!confirm(`„${job.name}“ wiederherstellen?\n${note}\nJetzt fortfahren?`)){
    resetRestore();
    reportBackup('Wiederherstellung abgebrochen.');
    return;
  }
  if(job.copy){
    try{
      const file=job.handle?await job.handle.getFile():job.checkedFile;
      must(await file.text()===job.copy,'Vorsicherung nicht mehr verfügbar oder geändert.');
    }catch(error){
      job.verified=false;
      job.handle=null;
      $('replaceData').hidden=true;
      $('prepareBackup').hidden=false;
      throw Error('Vorsicherung nicht mehr verfügbar oder geändert. Bitte erneut sichern.');
    }
  }
  await transact(state=>{
    must(JSON.stringify(state)===job.previous,'Bestand zwischenzeitlich geändert. Bitte Wiederherstellung neu starten.');
    for(const key of Object.keys(state))delete state[key];
    Object.assign(state,job.incoming);
  });
  resetRestore();
  bookCache.clear();fleeceCache.clear();planCache.clear();previewChoices.clear();
  await refreshSettings();
  reportBackup('Wiederhergestellt · '+job.name+(job.location?' · Vorsicherung unter '+job.location:''));
}
async function envelope(book){
  const payload=JSON.stringify(book);
  return {format:'freiraum-katalog-2',payload,sha256:await digest(payload)};
}
async function importSource(file,kind){
  let packed;
  if(desktop&&/\.xlsx$/i.test(file.name)){
    const reply=await fetch('./excel/'+kind,{method:'POST',body:file});
    packed=await reply.json();
    must(reply.ok,packed.error||'Excel-Import fehlgeschlagen.');
  }else packed=unpack(await file.text());
  const book=await decodePackage(packed);
  must(book.kind===kind,'Die Datei gehört zu einer anderen Quellenart.');
  const current=await transact(s=>{
    const existing=s.books[book.version];
    if(existing)must(JSON.stringify(existing)===JSON.stringify(book),'Inhalt widerspricht einem vorhandenen Quellenstand.');
    const same=s.active[kind]===book.version;
    s.books[book.version]=book;s.active[kind]=book.version;
    (s.importlog??=[]).push({kind,version:book.version,filename:file.name,activated:!same,stamp:iso(),result:file.name+' · '+(same?'Bereits aktuell':'Übernommen')+' · '+book.version.slice(-12)});
    return same;
  });
  await bootstrap();
  return (current?'Bereits aktuell. ':'Übernommen. ')+book.detail+' Stand '+book.version.slice(-12);
}
async function refreshSettings(){
  $('settingsDialog').close();await bootstrap();render();settingsDialog();
}
async function dataAction(fn){
  if(S.busy)return;
  S.busy=true;
  const dialog=$('settingsDialog');dialog.inert=true;
  $('settingsError').hidden=true;
  try{await fn();}catch(error){
    if($('backupFeedback')){
      reportBackup(fileError(error),true);
      return;
    }
    const box=$('settingsError');if(box){box.hidden=false;box.textContent=fileError(error);}else toast(error.message,true);}
  finally{dialog.inert=false;S.busy=false;}
}
document.addEventListener('change',event=>{
  const input=event.target;
  if(input.type!=='file'||!input.files[0]||!input.closest('#settingsDialog'))return;
  const file=input.files[0];input.value='';
  dataAction(async()=>{
    must(!S.settingsFormDirty,'Geänderte Einstellungen zuerst speichern.');
    if(input.dataset.source){
      const k=input.dataset.source;
      try{const msg=await importSource(file,k);await refreshSettings();$('status_'+k).textContent=msg;}
      catch(error){
        const result=file.name+' · '+error.message;
        await transact(s=>{(s.importlog??=[]).push({kind:k,stamp:iso(),result});});
        $('status_'+k).textContent=result;return;
      }
    }else if(input.id==='restore2'){
      await startRestore(file);
    }else if(input.id==='checkBackup'){
      await verifyPrevious(file);
    }
  });
});
function fileError(error){
  if(error.name==='AbortError')return 'Auswahl abgebrochen.';
  if(error.name==='NotAllowedError')return 'Kein Zugriff auf die Ablage. Berechtigung und Ordner prüfen.';
  if(error instanceof SyntaxError)return 'Die Datei enthält keine gültigen JSON-Daten.';
  return error.message||'Datei konnte nicht verarbeitet werden.';
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button||S.busy)return;
  if(button.dataset.import)$('import_'+button.dataset.import).click();
  if(button.dataset.package)dataAction(async()=>{
    const kind=button.dataset.package;
    try{
      const folder=await chooseFolder('Quelldaten');
      const state=await transact(),book=state.books[state.active[kind]];
      const name=book.source.replace('.xlsx','')+'_'+book.version.slice(-12)+'_'+uuid().slice(0,8)+'.json';
      $('status_'+kind).textContent=await sendFile(folder,name,JSON.stringify(await envelope(book)));
    }catch(error){
      $('status_'+kind).textContent=fileError(error);
    }
  });
  if(button.id==='chooseBackup'){
    resetRestore();
    reportBackup('Sicherung aus „Datensicherungen“ oder einem anderen Ordner auswählen.');
    $('restore2').click();
  }
  if(button.id==='verifyBackup')$('checkBackup').click();
  if(button.id==='cancelBackup'){
    resetRestore();
    reportBackup('Wiederherstellung abgebrochen.');
  }
  if(button.id==='prepareBackup'||button.id==='replaceData'||button.id==='export2')dataAction(async()=>{
    must(!S.settingsFormDirty,'Geänderte Einstellungen zuerst speichern.');
    if(button.id==='prepareBackup')return savePrevious();
    if(button.id==='replaceData')return replaceData();
    const folder=await chooseFolder('Datensicherungen');
    const text=await backupFile(await transact());
    reportBackup(await sendFile(folder,fileName('Sicherung'),text));
  });
});
$('settingsDialog').addEventListener('close',()=>{restoreJob=null;});
async function offlineCheck(){
  if(desktop){$('ready').textContent='Windows · SQLite';$('stopbutton').hidden=false;return;}
  try{
    await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller){$('ready').textContent='Online erneut öffnen';return;}
    const channel=new MessageChannel();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(reject,12000);
      channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();e.data==='ready-25r2'?resolve():reject();};
      navigator.serviceWorker.controller.postMessage('check-25r2',[channel.port2]);
    });
    await transact();$('ready').textContent='Offline bereit';
  }catch{$('ready').textContent='Offline-Prüfung offen · online erneut öffnen';}
}
navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(!desktop)offlineCheck();});
