'use strict';
const kinds=['fabric','foam','work','matrix'];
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
// Keep workbook values intact. Only numeric Excel cells may use exponents.
function checkRepeats(book){
  const cells=new Map(),headers=new Map();
  for(const [address,type,value,formula] of book.sheets.Lieferanten){
    cells.set(address,{type,value,formula});
    if(!['Lieferant','Kett','Schuss'].includes(value))continue;
    const [,col,row]=/^([A-Z]+)(\d+)$/.exec(address);
    if(!headers.has(row))headers.set(row,{});
    headers.get(row)[value]=col;
  }
  const header=[...headers].find(([,h])=>h.Lieferant&&h.Kett&&h.Schuss);
  must(header,'Quelle_Stoffe.xlsx · Lieferanten · Spalten Kett und Schuss prüfen.');
  const [first,cols]=header;
  const check=(field,row,value,cell)=>{
    const text=String(value??'').trim();
    const numeric=cell?.type==='n';
    const syntax=numeric?/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/:/^[0-9]+(?:[.,][0-9]+)?$/;
    const n=Number(text.replace(',','.'));
    must((!text&&!cell?.formula||syntax.test(text)&&n>=0&&n<=10000)&&
      (!cell||['n','s','inlineStr','str'].includes(cell.type))&&
      n===Number(String(cell?.value??'').trim().replace(',','.')),
      'Quelle_Stoffe.xlsx · Lieferanten · Zeile '+row+' · '+field+': Bitte eine gültige Zahl ohne Einheit eingeben oder das Feld leer lassen.');
  };
  for(const [address,cell] of cells){
    const [,col,row]=/^([A-Z]+)(\d+)$/.exec(address);
    if(+row<=+first)continue;
    for(const field of ['Kett','Schuss'])if(col===cols[field])check(field,row,cell.value,cell);
  }
  for(const article of book.records){
    const row=article.id.split(':').at(-1);
    for(const field of ['Kett','Schuss'])check(field,row,article['raw_'+field.toLowerCase()],cells.get(cols[field]+row));
  }
}
// Only the selection cache needs normalized numbers. Preserve the original
// workbook, record strings, source identifiers and every historical position.
function selectableRecords(book){
  if(book?.kind!=='fabric')return book?.records??[];
  checkRepeats(book);
  return book.records.map(row=>{
    const item={...row};
    for(const k of ['raw_kett','raw_schuss']){
      const text=String(row[k]??'').trim();
      if(text&&sourceNumber(text)===null)item[k]=Freiraum.n(text);
    }
    return item;
  });
}
function checkMaterial(book){
  const rows=book.records.filter(r=>r.sheet==='Material');
  const cells=new Map(),table=new Map();
  for(const [cell,type,value,formula] of book.sheets.Material??[]){
    const [,col,index]=/^([A-Z]+)(\d+)$/.exec(cell);
    must(!['e','b'].includes(type)&&!(formula!=null&&value==null),'Material · Excel-Wert fehlt.');
    if(value==null||!String(value).trim())continue;
    if(!table.has(index))table.set(index,new Map());
    table.get(index).set(col,String(value).trim());
    cells.set(cell,String(value).trim());
  }
  const headers=['Bezeichnung','Einheit','EK','VK'];
  const header=[...table].find(([,row])=>headers.every(name=>[...row.values()].includes(name)));
  must(header&&rows.length&&new Set(rows.map(r=>r.name.toLowerCase())).size===rows.length,'Material unvollständig oder doppelt.');
  const [name,unit,ek,vk]=headers.map(key=>[...header[1]].find(([,v])=>v===key)[0]);
  const data=[...table.keys()].filter(i=>+i>+header[0]);
  const valid=(v,x)=>Number.isFinite(v)&&v>=0&&v<=1000000&&!!decimal(x)&&v===Number(String(x).replace(',','.'));
  must(data.length===rows.length&&rows.every((r,i)=>{
    const line=data[i];
    return r.cell===vk+line&&r.name===cells.get(name+line)&&r.unit&&r.unit===cells.get(unit+line)&&
      valid(r.ek,cells.get(ek+line))&&valid(r.vk,cells.get(vk+line))&&r.value===r.vk;
  }),'Material · Bezeichnung, Einheit, EK oder VK prüfen.');
  must(rows.some(r=>r.name.toLowerCase()==='vlies'&&/^m[²2]$/i.test(r.unit)),'Material · Vlies in m² fehlt.');
}
function checkMatrix(book){
  const cells=new Map(book.sheets.Tabelle1.map(([k,t,v])=>[k,String(v??'').trim()]));
  const names=new Set(book.records.map(r=>artName(r.name)));
  must(book.records.length===matrixNames.length&&matrixNames.every(x=>names.has(x)),'Matrix · Art prüfen.');
  const rows=new Map();
  for(const [key,val] of cells)if(/^B\d+$/.test(key)&&val){
    must(/^[A-K]$/.test(val)&&!rows.has(val),'Matrix · Kennungen prüfen.');
    rows.set(val,key.slice(1));
  }
  must(rows.size===11&&cells.get('C'+rows.get('A'))?.toLowerCase()==='glatt','Matrix · Glatt oder Zuordnungen fehlen.');
  const header=Math.min(...rows.values())-1;
  for(const [key,name] of Object.entries({B:'boden mit abnaht',C:'seitlich boden',D:'hinten boden',E:'lose',F:'hinten und vorne bezogen',G:'polsternase',H:'formschaum',I:'platte',J:'schaum',K:'kissen'}))
    must(cells.get('C'+rows.get(key))?.toLowerCase()===name,'Matrix · Zeile '+key+' prüfen.');
  for(const r of book.records){
    must(dictionary(r.marks)&&cells.get(r.column+header)===r.name&&Object.keys(r.marks).every(k=>rows.has(k)),'Matrix · Zuordnung fehlt.');
    for(const [key,row] of rows){
      const mark=cells.get(r.column+row)||'',label=cells.get('C'+row);
      must(label&&/^x?$/i.test(mark)&&r.marks[key]===(mark?label:undefined),'Matrix · Zuordnung '+key+' prüfen.');
    }
  }
}
function validateBook(book){
  const {kind,version,source,records,sheets}=book;
  must(kinds.includes(kind)&&new RegExp('^'+kind+'-[a-f0-9]{64}$').test(version)&&source===SOURCE_NAMES[kind],'Quellenkennung oder Herkunft ungültig.');
  must(Array.isArray(records)&&records.length>0&&dictionary(sheets),'Quelle unvollständig.');
  const sheetNames=kind==='fabric'?['Lieferanten']:['foam','matrix'].includes(kind)?['Tabelle1']:['Stundensätze','Platten','Pauschalen','Zusätze'];
  must(sheetNames.every(sheet=>Array.isArray(sheets[sheet])&&sheets[sheet].length),'Pflichtblatt fehlt.');
  must(records.every(r=>typeof r.name==='string'&&r.name.trim()),'Artikel- oder Leistungsname fehlt.');
  if(kind==='matrix'){
    checkMatrix(book);
    must(records.some(r=>establishedArts.includes(artName(r.name))&&r.marks.A&&r.marks.I&&r.marks.J),'Matrix · Keine unterstützte Art mit Glatt, Platte und Schaum.');
    return;
  }
  if(kind==='work'){
    if(records.some(r=>r.sheet==='Material')){
      checkMaterial(book);
      sheetNames.push('Material');
    }
    must(records.every(r=>sheetNames.includes(r.sheet)&&decimal(r.value)),'Arbeitswert fehlt.');
    must(sheetNames.every(sheet=>records.some(r=>r.sheet===sheet)),'Arbeitsquelle unvollständig.');
    const limits=records.filter(r=>r.sheet==='Platten').map(r=>r.limit);
    must(limits.length===4 && limits.filter(n=>n===null).length===1 && limits.filter(n=>Number.isFinite(n)&&n>0).length===3 && new Set(limits).size===4,'Plattenklassen ungültig.');
    must(['facharbeiter','facharbeiter regie'].every(name=>records.some(r=>r.sheet==='Stundensätze'&&r.name.toLowerCase()===name)),'Stundensatz fehlt.');
  }else{
    must(new Set(records.map(r=>r.id)).size===records.length&&records.every(r=>typeof r.id==='string'&&r.id.startsWith(version+':')),'Artikelkennungen ungültig.');
    if(kind==='fabric')checkRepeats(book);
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
    if(order.section2||p.r1){
      const matrix=state.books[refs.matrix]?.records;
      must(p.r1&&order.section2&&p.rules===matrixCode(p.work,matrix)&&executions(p.rules).includes(p.execution),'Ausführung und Quellenstand prüfen.');
    }else if(order.pricing==='4.0'){
      const matrix=state.books[refs.matrix]?.records;
      const marks=matrix?.find(row=>artName(row.name)===p.work)?.marks;
      must(establishedArts.includes(p.work)&&p.execution==='glatt'&&(!matrix||marks?.A&&marks.J&&marks.K),
           'Art oder Ausführung nicht freigegeben.');
    }
    const area=order.work_areas.find(a=>a.id===p.area_id);
    must(area?.category==='Polsterungen'&&area.subcategory==='Sitzplatte glatt','Arbeitsbereich der Position prüfen.');
    if(p.fabric?.mode==='new'&&p.fabric.id&&order.catalog_versions){
      const row=state.books[refs.fabric]?.records.find(r=>r.id===p.fabric.id);
      must(row && p.fabric.gross_vk===row.gross_vk,'Stoff oder Preis gehört nicht zum Angebotsstand.');
    }
    if(p.foam_article&&order.catalog_versions)must(state.books[refs.foam]?.records.some(r=>r.id===p.foam_article),'Schaumqualität gehört nicht zum Angebotsstand.');
    const pick=p.position_services;
    if(pick){
      if('free' in pick){
        must(dictionary(pick.free)&&Object.keys(pick.free).length&&Object.entries(pick.free).every(([k,x])=>
          ['time','fixed'].includes(k)&&typeof x?.name==='string'&&x.name.trim()&&validExtra(x.value)),'Freies Extra ungültig.');
        if(pick.free.time)must(decimal(sourceRate(state.books[pick.version]?.records||[],p.billing)),'Stundensatz fehlt.');
      }
      const available=servicesFor(pick.version);
      // r4 binds each position's extras to the work catalog selected at entry.
      must(state.books[pick.version]?.kind==='work','Arbeitsquelle der Position fehlt.');
      must(Array.isArray(pick.indices)&&new Set(pick.indices).size===pick.indices.length&&
        pick.indices.every(i=>Number.isInteger(i)&&i>=0&&i<available.length&&(!p.r1||!reservedLabor(available[i]))),'Positionsextras ungültig.');
    }
  }
}
function validExtra(value){
 return typeof value==='string'&&/^\d+(?:[,.]\d+)?$/.test(value)&&!!decimal(value)&&Number.isSafeInteger(Math.round(Number(value.replace(',','.'))*100));
}
function needs40(books,orders){
  return Object.values(books).some(b=>b.kind==='matrix'||b.kind==='work'&&b.records.some(r=>r.sheet==='Material'))||
    orders.some(o=>o.pricing==='4.0'||o.items.some(p=>'nose_length2_cm' in p||'nose_width2_cm' in p)||o.keep_fields?.some(k=>['nose_length2_cm','nose_width2_cm'].includes(k)));
}
function hasFreeExtras(o){return o.items.some(p=>p.position_services?.free);}
function validateArchive(state){
  validateSettings(state.settings);
  if('mailTemplates' in state)validateMailTemplates(state.mailTemplates);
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
      must(v&&!v.proposal&&v.id===choice.id&&(!g.items.some(Freiraum.needsStrips)||JSON.stringify(choice.sections)===JSON.stringify(sectionOrder(v)))&&(g.fabric.mode==='provided'||o.fabric_overrides[g.key]==null||Freiraum.quantities(g,v,o.fabric_overrides[g.key]).valid),'Zuschnittwahl oder Bestelllänge ist ungültig.');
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
    `;
}
let restoreJob=null;
const directoryAvailable=()=>desktop&&typeof window.showDirectoryPicker==='function';
function backupControls(){
  restoreJob=null;
  return `<h3>Datensicherung</h3>
    <p>Gesamter gespeicherter Bestand mit Kunden, Angeboten, Räumen, Historie, Quellen, Fotos und Papierkorb. Die lokale Rückkehrkopie bleibt auf diesem Gerät.</p>
    <div class="file-actions">
      <button type="button" id="export2">Sicherung erstellen</button>
      <button type="button" id="chooseBackup">Sicherung wiederherstellen</button>
    </div>
    <input hidden type="file" id="restore2" accept=".json,application/json">
    <button id="useRecovery" type="button">Lokale Rückkehrkopie prüfen</button>
    <div id="backupChoice"></div>
    <div id="backupFeedback" role="status"></div>
    <div class="file-actions">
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
  for(const id of ['replaceData','cancelBackup'])$(id).hidden=true;
}
function backupName(d=new Date()){
  const two=n=>String(n).padStart(2,'0');
  return 'V_4.0_r2_Beta_'+[String(d.getFullYear()).padStart(4,'0'),two(d.getMonth()+1),two(d.getDate()),
    two(d.getHours())+two(d.getMinutes())+two(d.getSeconds())].join('_')+'.json';
}
function pendingInputs(){
  return S.orderDirty||S.areaEntryDirty||S.formDirty||S.customerFormDirty||S.settingsFormDirty||document.querySelector('[data-unsaved="true"]');
}
function requireSaved(){
  must(!pendingInputs(),'Vor dem Ersetzen offene Eingaben zuerst speichern oder bewusst verwerfen. Die bisherigen Daten bleiben erhalten.');
}
async function backupFile(data){
  validateState(data);
  await checkSavedPlans(data);
  await verifyPhotos(data);
  const payload=JSON.stringify(data);
  return JSON.stringify({format:'freiraum-sicherung-4-0-r2-beta',payload,sha256:await digest(payload)});
}
async function readBackup(file){
  const tip=' Bei Dropbox die Datei zuerst vollständig nach „Auf meinem iPad“ kopieren und dort erneut auswählen.';
  let content;
  try{content=new Uint8Array(await file.arrayBuffer());}
  catch{throw Error('Kein vollständiger Dateizugriff.'+tip);}
  must(content.length&&content.length===file.size,'Datei leer oder unvollständig gelesen.'+tip);
  let backup;
  try{backup=unpack(new TextDecoder('utf-8',{fatal:true}).decode(content));}
  catch{throw Error('Keine lesbare JSON-Sicherung.'+tip);}
  must(backup&&['freiraum-sicherung-4-0-r1','freiraum-sicherung-4-0-r2-beta'].includes(backup.format),'Bitte eine gültige Datei aus 4.0 r1 oder 4.0 r2 Beta auswählen. Frühere Bestände in der zugehörigen Version öffnen.');
  must(typeof backup.payload==='string'&&await digest(backup.payload)===backup.sha256,
       'Prüfsumme stimmt nicht. Die Sicherung ist unvollständig oder beschädigt.'+tip);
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
  requireSaved();
  reportBackup('Sicherung wird geprüft …');
  const incoming=file?await readBackup(file):await recoveryState();
  if(!file){
    must(incoming,'Auf diesem Gerät gibt es noch keine lokale Rückkehrkopie.');
    await backupFile(incoming);
  }
  const current=await transact(),previous=JSON.stringify(current);
  const remember=previous!==JSON.stringify(blank());
  if(remember)await backupFile(current);
  const name=file?.name||'Lokale Rückkehrkopie';
  const summary=s=>s.customers.length+' Kunden · '+s.orders.length+' Angebote · '+s.history.length+' Revisionen · '+
    (s.photos?.length||0)+' Fotos · '+s.orders.reduce((n,o)=>n+(o.rooms?.length||0),0)+' Räume';
  restoreJob={incoming,previous,remember,name};
  const box=$('backupChoice');
  for(const label of ['Aktuell · '+summary(current),name+' · '+summary(incoming)]){
    const row=document.createElement('p');row.textContent=label;box.append(row);
  }
  $('cancelBackup').hidden=$('replaceData').hidden=false;
  reportBackup(remember?'Der bisherige Bestand wird zur lokalen Rückkehrkopie. Eine ältere Rückkehrkopie wird dabei ersetzt. Extern sichern ist freiwillig.':'Leerer Bestand. Bitte Wiederherstellung bestätigen.');
}
async function replaceData(){
  const job=restoreJob;
  must(job,'Zuerst die Sicherung auswählen.');
  requireSaved();
  if(!confirm('Gesamten Bestand durch „'+job.name+'“ ersetzen?'+(job.remember?' Der bisherige Stand ersetzt die letzte lokale Rückkehrkopie.':''))){
    resetRestore();reportBackup('Wiederherstellung abgebrochen.');return;
  }
  await transact(state=>{
    must(JSON.stringify(state)===job.previous,'Bestand zwischenzeitlich geändert. Bitte Wiederherstellung neu starten.');
    for(const key of Object.keys(state))delete state[key];
    Object.assign(state,job.incoming);
  },job.remember);
  resetRestore();
  searchWorker?.terminate();searchWorker=null;
  bookCache.clear();fleeceCache.clear();planCache.clear();previewChoices.clear();
  Object.assign(S,{view:'home',order:null,draft:null,edit:null,activeArea:null,calcReturn:null,
    planReturn:null,offerFilter:'all',offerQuery:'',clientQuery:'',orderDirty:false,formDirty:false});
  await refreshSettings();
  reportBackup('Wiederhergestellt · '+job.name+(job.remember?' · Voriger Stand als lokale Rückkehrkopie verfügbar.':''));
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
  if(book.kind==='work')checkMaterial(book);
  must(book.kind===kind,'Die Datei gehört zu einer anderen Quellenart.');
  const current=await transact(s=>{
    must(s.active[kind]===S.sources.versions[kind],conflictText);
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
  const file=input.files[0];
  dataAction(async()=>{
    must(!S.settingsFormDirty,'Geänderte Einstellungen zuerst speichern.');
    if(input.dataset.source){
      must(!document.querySelector('[data-unsaved="true"]'),'Geänderte Menge zuerst speichern oder verwerfen.');
      const k=input.dataset.source;
      try{const msg=await importSource(file,k);await refreshSettings();$('status_'+k).textContent=msg;}
      catch(error){
        const result=file.name+' · '+error.message;
        await transact(s=>{(s.importlog??=[]).push({kind:k,stamp:iso(),result});});
        $('status_'+k).textContent=result;return;
      }
    }else if(input.id==='restore2'){
      await startRestore(file);
    }
  }).finally(()=>{input.value='';});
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
    if(pendingInputs()){reportBackup('Vor der Wiederherstellung die offenen Eingaben speichern oder bewusst verwerfen.',true);return;}
    reportBackup('Sicherung aus „Datensicherungen“ oder einem anderen Ordner auswählen.');
    $('restore2').click();
  }
  if(button.id==='useRecovery')dataAction(()=>startRestore(null));
  if(button.id==='cancelBackup'){
    resetRestore();
    reportBackup('Wiederherstellung abgebrochen.');
  }
  if(button.id==='replaceData'||button.id==='export2')dataAction(async()=>{
    must(!S.settingsFormDirty,'Geänderte Einstellungen zuerst speichern.');
    if(button.id==='export2'&&pendingInputs()&&!confirm('Offene Eingaben bleiben in der Maske. Nur den zuletzt gespeicherten Gesamtbestand sichern?'))return;
    if(button.id==='replaceData')return replaceData();
    const folder=await chooseFolder('Datensicherungen');
    const text=await backupFile(await transact());
    reportBackup(await sendFile(folder,backupName(),text));
  });
});
$('settingsDialog').addEventListener('close',()=>{restoreJob=null;});
let offlineGeneration=0;
async function offlineCheck(){
  if(desktop){$('ready').textContent='Windows · SQLite';$('stopbutton').hidden=false;return;}
  const generation=++offlineGeneration;
  $('ready').textContent='Offline-Prüfung läuft';
  let timer,channel,active=true;
  const check=async()=>{
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    if(!active||generation!==offlineGeneration)return;
    const controller=navigator.serviceWorker.controller;
    if(!controller)return 'Online erneut öffnen';
    channel=new MessageChannel();
    await new Promise((resolve,reject)=>{
      channel.port1.onmessage=e=>e.data==='ready-40r1'?resolve():reject();
      controller.postMessage('check-40r1',[channel.port2]);
    });
    await transact();
    must(controller===navigator.serviceWorker.controller,'Offline-Prüfung erneut starten.');
    return 'Offline bereit';
  };
  let status='Offline-Prüfung offen · online erneut öffnen';
  try{
    status=await Promise.race([check(),new Promise((_,reject)=>{timer=setTimeout(reject,12000);})]);
  }catch{/* Leave the unverified status in place. */}
  finally{
    active=false;clearTimeout(timer);channel?.port1.close();
    if(generation===offlineGeneration)$('ready').textContent=status;
  }
}
navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(!desktop)void offlineCheck();});
