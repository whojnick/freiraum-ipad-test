'use strict';
const deliveryLabel=o=>o.delivery==='complete'?'Vollständig':'Benötigt Nachbearbeitung';
function jobData(state,id){
 const o=state.orders.find(x=>x.id===id);
 must(o&&!state.trash.some(x=>x.id===id),'Angebot nicht mehr verfügbar.');
 const refs=new Set([...Object.values(o.catalog_versions||{}),o.extra_work_version,...o.items.map(p=>p.position_services?.version)].filter(Boolean));
 return {order:o,customer:state.customers.find(c=>c.id===o.customer_id),
   photos:(state.photos||[]).filter(p=>p.order_id===id),books:Object.fromEntries([...refs].map(k=>[k,state.books[k]]))};
}
async function jobBytes(data){
 const payload=JSON.stringify(data);
 return bytes(JSON.stringify({format:'freiraum-auftrag-3-0-beta',payload,sha256:await digest(payload)}));
}
function checkConflict(s,data){
 const {order:o,customer:c,books,photos}=data;
 must(!s.orders.some(x=>x.id===o.id),'Konflikt · Dieser Auftrag ist bereits vorhanden, eventuell im Papierkorb.');
 must(!o.quote_no.trim()||!s.orders.some(x=>x.quote_no.trim().toLowerCase()===o.quote_no.trim().toLowerCase()),'Konflikt · Angebotsnummer bereits vergeben.');
 const existing=s.customers.find(x=>x.id===c.id);
 must(!existing||JSON.stringify(existing)===JSON.stringify(c)&&!s.trash.some(x=>x.id===c.id),'Konflikt · Kunde geändert oder im Papierkorb.');
 must(!s.customers.some(x=>x.id!==c.id&&(c.number.trim()&&c.number.trim()===x.number.trim()||c.name.trim().toLowerCase()===x.name.trim().toLowerCase())),'Konflikt · Kundenname oder Kundennummer gehört zu einer anderen Kennung.');
 for(const [key,b] of Object.entries(books))must(!s.books[key]||JSON.stringify(s.books[key])===JSON.stringify(b),'Konflikt · Quellenstand weicht ab.');
 must(!photos.some(p=>s.photos?.some(x=>x.id===p.id)),'Konflikt · Fotokennung bereits vorhanden.');
 return existing;
}
async function readJob(file){
 const env=unpack(await file.text());
 must(['freiraum-auftrag-3-0-beta','freiraum-auftrag-2-5-beta-r5','freiraum-auftrag-2-5-beta-r4','freiraum-auftrag-2-5-beta-r3','freiraum-auftrag-2-5-beta-r1','freiraum-auftrag-2-5-beta','freiraum-auftrag-r5'].includes(env.format)&&typeof env.payload==='string'&&env.sha256===await digest(env.payload),'Ungültige oder beschädigte Übergabe (3.0 Beta, 2.5 Beta r5, r4, r3, r2, r1, 2.5 Beta oder 2.0 Beta r5).');
 const data=unpack(env.payload),{order:o,customer,photos,books}=data;
 must(o?.customer_id===customer?.id&&Array.isArray(photos)&&dictionary(books),'Zuordnung der Übergabe fehlt.');
 if(env.format==='freiraum-auftrag-2-5-beta')must(['open','sent','completed'].includes(o.processing_status),'Unbekannter 2.5-Bearbeitungsstatus.');
 if(env.format==='freiraum-auftrag-r5')must(['open','completed'].includes(o.processing_status),'Unbekannter r5-Bearbeitungsstatus.');
 const test={...blank(),orders:[o],customers:[customer],books,photos};
 orderOK(o,test);o.source_revision=o.revision;o.revision=1;
 test.history=[o];validateState(test);await verifyPhotos(test);await checkSavedPlans(test);
 must(Object.keys(jobData(test,o.id).books).length===Object.keys(books).length,'Nicht zugeordnete Quelle.');
 return data;
}
async function applyJob(data){
 await transact(s=>{
   const existing=checkConflict(s,data);
   if(!existing)s.customers.push(data.customer);
   for(const [key,b] of Object.entries(data.books))s.books[key]??=b;
   s.orders.push(data.order);s.history.push(clone(data.order));(s.photos??=[]).push(...data.photos);
   validateState(s);
 });
 await bootstrap();S.offerQuery='';S.offerFilter='all';render();
}
function importJob(){$('jobFile').value='';$('jobFile').click();}
$('jobFile').onchange=()=>run(async()=>{
 const f=$('jobFile').files[0];if(!f)return;
 try{
  const data=await readJob(f),o=data.order;
  const same=checkConflict(await transact(),data);
  if(!confirm([o.customer.name,o.title,o.quote_no,deliveryLabel(o),o.items.length+' Positionen · '+data.photos.length+(data.photos.length===1?' Foto':' Fotos'),
   same?'Identischer Kundenstamm wird verwendet.':'Kunde wird neu angelegt.',
   'Als neuen Auftrag einlesen? Die lokale Historie beginnt mit dem übergebenen Stand.'].join('\n')))return;
  await applyJob(data);toast('Auftrag eingelesen. '+o.title);
 }catch(e){alert('Einlesen fehlgeschlagen. '+e.message);}
});
function outputPart(value,limit=36){
 return Array.from(String(value??'').normalize('NFC').trim().replace(/[^\p{L}\p{N}_-]+/gu,'_').replace(/^_+|_+$/g,'')).slice(0,limit).join('');
}
const outputFolders=['01_Angebot','02_Werkstatt','02_Werkstatt/Fotos','03_Materialbestellung','04_Datenübergabe'];
const issuedNames=new Map();
function outputNames(o,now){
 const two=n=>String(n).padStart(2,'0');
 const day=[now.getFullYear(),two(now.getMonth()+1),two(now.getDate())].join('_');
 const clock=[now.getHours(),now.getMinutes(),now.getSeconds()].map(two).join('');
 const c=o.customer;
 const customer=[c.company,c.last_name].map(x=>outputPart(x,20)).filter(Boolean).join('_')||outputPart(c.name)||'ohne_Name';
 const base=[day,customer,outputPart(o.quote_no,24)||'ohne_Nummer'].join('_');
 const key=base+'_'+clock,count=1+(issuedNames.get(key)||0);
 issuedNames.set(key,count);
 const stem=base+(count>1?'_Ausgabe_'+count:'');
 return {root:stem+'_'+clock+'/',name:kind=>stem+(kind?'_'+kind:'')+'_'+clock};
}
const docTypes={job:'Übergabedatei',bundle:'Gesamtpaket',offer:'Angebot · PDF',fabric:'Stoff · PDF',plates:'Platten · PDF',survey:'Erfassung · Excel',materials:'Bestellung · Excel',pictures:'Fotos · ZIP'};
async function buildFiles(kind,now=new Date(),currentCustomer=false){ 
 const state=await transact(),data=jobData(state,S.order.id),o=data.order;
 must(S.order.revision===o.revision,'Das Angebot wurde geändert. Bitte neu öffnen.');
 must(!Rooms.onlyFloor(o)||['job','pictures'].includes(kind),'Bodenbelag ist nur als Raumaufmaß verfügbar.');
 must(kind==='job'||o.delivery==='complete','Bitte zuerst den Status speichern.');
 const {root,name:filename}=outputNames(kind==='offer'&&currentCustomer?{...o,customer:data.customer}:o,now);
 const files=[],all=kind==='bundle',wanted=k=>all||kind===k;
 const add=(folder,name,ext,body)=>files.push({path:root+folder+'/'+filename(name)+'.'+ext,body});
 const errors=[];
 if(wanted('job'))add('04_Datenübergabe','Datenübergabe','freiraum',await jobBytes(data));
 if(wanted('pictures'))for(const [i,p] of data.photos.filter(p=>!p.room_id).entries())add('02_Werkstatt/Fotos','Foto_'+String(i+1).padStart(3,'0'),'jpg',base64Bytes(p.jpeg));
 if(wanted('offer')){
   if(o.items.some(Freiraum.needsFabric))errors.push('Angebot fehlt · Stoff nicht zugeordnet.');
   else add('01_Angebot','Angebot','pdf',await offerPDF(currentCustomer?{...o,customer:data.customer}:o));
 }
 if(wanted('plates')){
   if(o.items.some(p=>p.plate_mode==='new'))add('02_Werkstatt','Platten','pdf',await platesPDF(o));
   else errors.push('Keine neuen Platten.');
 }
 if(['bundle','fabric','survey','materials'].includes(kind)){
   const groups=await outputGroups(o);
   if(wanted('fabric')){
     if(groups.length)add('02_Werkstatt','Stoff','pdf',await fabricPDF(o,groups));
     else errors.push('Kein Stoffzuschnitt vorhanden.');
   }
   if(wanted('survey'))add('04_Datenübergabe','Erfassung','xlsx',workbook(surveySheets(o,groups,data.books)));
   if(wanted('materials'))add('03_Materialbestellung','Materialbestellung','xlsx',workbook(materialSheets(o,groups,data.books)));
 }
 must(files.length,errors.join(' ')||'Keine Dateien vorhanden.');
 const multi=all||kind==='pictures';
 const name=multi?filename(all?'':'Fotos')+'.zip':files[0].path.split('/').at(-1);
 const type=multi?'application/zip':name.endsWith('.pdf')?'application/pdf':name.endsWith('.xlsx')?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/octet-stream';
 const folders=all?outputFolders.map(folder=>({path:root+folder+'/',body:new Uint8Array()})):[];
 return {files,errors,customer:data.customer,file:new File([multi?zip([...folders,...files]):files[0].body],name,{type})};
}
// This browser preference never enters an order, a backup or a tablet transfer.
async function outputPreference(folder){
 const db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('Freiraum · Ausgabeordner',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('local');
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
 });
 try{
   return await new Promise((resolve,reject)=>{
     const tx=db.transaction('local',folder?'readwrite':'readonly'),s=tx.objectStore('local');
     const req=folder?s.put(folder,'output'):s.get('output');
     tx.oncomplete=()=>resolve(req.result);
     tx.onabort=()=>reject(tx.error);
   });
 }finally{db.close();}
}
async function storeTree(folder,files,all=true){
 const root=files[0].path.split('/')[0];
 const save=async()=>{
   try{await folder.getDirectoryHandle(root);throw Error('Ordner existiert bereits. Ausgabe erneut auswählen.');}
   catch(e){if(e.name!=='NotFoundError')throw e;}
   const target=await folder.getDirectoryHandle(root,{create:true});
   if(all)for(const path of outputFolders){
     let dir=target;
     for(const part of path.split('/'))dir=await dir.getDirectoryHandle(part,{create:true});
   }
   await writeOutputFiles(folder,files);
 };
 return navigator.locks?navigator.locks.request('freiraum-output-'+root,save):save();
}
async function writeOutputFiles(folder,files){
 for(const {path,body} of files){
   let dir=folder;const segments=path.split('/'),name=segments.pop();
   for(const segment of segments)dir=await dir.getDirectoryHandle(segment,{create:true});
   try{await dir.getFileHandle(name);throw Error('Datei existiert bereits. Neue Ausgabe erzeugen.');}catch(e){if(e.name!=='NotFoundError')throw e;}
   const h=await dir.getFileHandle(name,{create:true}),stream=await h.createWritable();
   try{await stream.write(body);await stream.close();}catch(e){await stream.abort().catch(()=>{});throw e;}
   const saved=new Uint8Array(await (await h.getFile()).arrayBuffer());
   must(saved.length===body.length&&saved.every((x,i)=>x===body[i]),'Gespeicherte Datei nicht vollständig. '+name);
 }
}
// The download attribute has no completion callback. A canceled click or
// a synchronous exception must not commit a status transition.
function startFileDownload(file){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(file);a.download=file.name;
 let event;
 a.addEventListener('click',e=>event=e,{once:true});
 try{
   a.click();
   if(!event||event.defaultPrevented)throw new DOMException('Abgebrochen','AbortError');
 }finally{setTimeout(()=>URL.revokeObjectURL(a.href),60000);}
}
function openDelivery(){
 let o=S.order;
 const d=$('delivery'),complete=o.delivery==='complete';
 const floor=Rooms.onlyFloor(o);
 const options=Object.keys(docTypes).filter(k=>k==='job'||complete&&(!floor||k==='pictures'));
 const live=S.customers.find(c=>c.id===o.customer_id);
 const changed=live&&['first_name','last_name','company','formal','name','address'].some(k=>live[k]!==o.customer[k]);
 const messages=materialNotes(o);
 if(floor)messages.push('Bodenbelag · Nur Raumaufmaß. Ohne Kalkulation oder Angebots-PDF.');
 else if(o.valuation.total==null)messages.push('Kalkulation offen. Das Angebot wird als Entwurf gekennzeichnet.');
 d.innerHTML=`<div class="dialoghead"><h2 id="deliveryTitle">Übergabe &amp; Ausgabe</h2><button id="endDelivery">Schließen</button></div>
 <div class="dialogbody"><strong>${esc(o.customer.name)} · ${esc(o.title)}</strong>
 <label>Übergabestatus<select id="jobStatus"><option value="pending">Benötigt Nachbearbeitung</option><option value="complete">Vollständig</option></select></label>
 <div class="actions"><button id="saveStatus" disabled>Status speichern</button></div>
 <p>Die Übergabe enthält diesen Angebotsstand mit Kunden-, Preis- und Quelldaten und Fotos. Nur intern weitergeben. Frühere Revisionen bleiben im Ausgangsbestand.</p>
 ${o.rooms?.length?'<p>'+o.rooms.length+' Räume samt Raumfotos in der internen Übergabe. Fotos-ZIP nur für Angebotsfotos. Alle Preis- und Materialausgaben betreffen ausschließlich Polsterungen.</p>':''}
 ${changed&&complete&&!floor?'<label class="checkline"><input id="livePDF" type="checkbox">Aktuellen Kundenstamm für dieses PDF verwenden · '+esc(live.name)+' (gespeichertes Angebot bleibt unverändert)</label>':''}
 ${messages.map(note).join('')}
 <div class="actions">${options.map(k=>`<button aria-pressed="false" data-output="${k}" ${k==='offer'&&o.items.some(Freiraum.needsFabric)?'disabled':''}>${docTypes[k]}</button>`).join('')}${complete&&!floor?`<button id="offerMail" aria-pressed="false" ${o.items.some(Freiraum.needsFabric)?'disabled':''}>Angebot per E-Mail</button>`:''}</div>
 <p id="jobResult" role="status"></p><div class="actions" id="jobActions"></div></div>`;
 const sel=$('jobStatus'),status=$('jobResult'),area=$('jobActions');
 sel.value=o.delivery||'pending';
 const dirty=()=>sel.value!==(o.delivery||'pending');
 let mailSession;
 const reset=selected=>{
   mailSession?.abort();mailSession=null;
   area.replaceChildren();status.replaceChildren();
   for(const b of d.querySelectorAll('[aria-pressed]'))b.setAttribute('aria-pressed',String(b===selected));
 };
 const close=()=>{if(!dirty()||confirm('Statusänderung verwerfen?')){reset();d.close();d.replaceChildren();}};
 $('endDelivery').onclick=close;d.oncancel=e=>{e.preventDefault();if(!d.inert)close();};
 if($('livePDF'))$('livePDF').onchange=()=>reset();
 sel.onchange=()=>{reset();sel.dataset.unsaved=String(dirty());$('saveStatus').disabled=!dirty();area.replaceChildren();status.textContent=dirty()?'Status zuerst speichern.':'';};
 async function task(fn){
   d.inert=true;
   try{await fn();}catch(e){status.textContent=e.name==='AbortError'?'Abgebrochen.':e.message;}
   finally{d.inert=false;}
 }
 $('saveStatus').onclick=()=>task(async()=>{
   const old=S.order;S.order={...old,delivery:sel.value};
   try{await persist(false);}catch(e){S.order=old;throw e;}
   render();openDelivery();
 });
 async function downloadFile(file,kind){
   must(S.order===o&&!dirty(),'Bitte den aktuellen Angebotsstand neu öffnen.');
   startFileDownload(file);
   if((kind==='bundle'||kind==='offer')&&o.processing_status==='open'){
     S.order={...o,processing_status:'complete'};
     try{await persist(false);}catch(e){S.order=o;throw Error('Download angefordert. Status nicht gespeichert. '+e.message);}
     o=S.order;render();
     status.textContent='Download angefordert · Bearbeitung jetzt „Vollständig“. Bitte die gespeicherte Datei prüfen. '+status.textContent;
   }
   return o;
 }
 function button(name,fn){
   const b=document.createElement('button');b.textContent=name;b.onclick=()=>task(fn);area.append(b);return b;
 }
 d.querySelectorAll('[data-output]').forEach(b=>b.onclick=()=>task(async()=>{
   reset();must(!dirty(),'Bitte zuerst den Status speichern.');reset(b);status.textContent='Ausgabe wird erstellt …';
   const {file,files,errors}=await buildFiles(b.dataset.output,new Date(),$('livePDF')?.checked);
   status.textContent=file.name+' · '+files.length+' Datei(en). '+errors.join(' ');
   button('Herunterladen',()=>downloadFile(file,b.dataset.output));
   if(navigator.canShare?.({files:[file]}))button('Teilen / Dateien',()=>navigator.share({files:[file]}));
   if(directoryAvailable()){
     let preferred=await outputPreference().catch(()=>null);
     const hint=document.createElement('div');hint.className='smalltext';
     const describe=()=>hint.textContent=preferred?'Vorauswahl „'+preferred.name+'“ · Im Dialog bestätigen oder ändern.':'Zum Beispiel Dropbox → Freiraum → Projekte wählen. Dieser Browser merkt sich die letzte Auswahl, sofern möglich.';
     describe();area.append(hint);
     button('In Zielordner ablegen',async()=>{
       let folder;
       if(preferred){
         try{folder=await window.showDirectoryPicker({id:'freiraum-output',startIn:preferred,mode:'readwrite'});}
         catch(e){
           if(e.name==='AbortError')throw e;
           preferred=null;
           hint.textContent='Vorauswahl nicht verfügbar. Bitte erneut auf „In Zielordner ablegen“ klicken und den Ordner wählen.';return;
         }
       }else folder=await chooseFolder('freiraum-output');
       try{await outputPreference(folder);preferred=folder;describe();}
       catch{preferred=null;hint.textContent='Der Browser konnte die Ordnerauswahl nicht dauerhaft speichern. Bei der nächsten Ausgabe erneut auswählen.';}
       status.textContent='Dateien werden abgelegt …';
       try{await storeTree(folder,files,b.dataset.output==='bundle');status.textContent=files.length+' Dateien geprüft in '+folder.name+'/'+files[0].path.split('/')[0]+'. '+errors.join(' ');}
       catch(e){throw Error('Ablage unvollständig. Bereits geschriebene Dateien prüfen. '+e.message);}
     });
   }else if(desktop)status.textContent+=' Direkte Ordnerwahl nicht verfügbar. Bitte beim Herunterladen den Zielordner wählen.';
   status.scrollIntoView({block:'nearest'});
 }));
 if($('offerMail'))$('offerMail').onclick=()=>task(async()=>{
   reset();
   must(!dirty(),'Bitte zuerst den Status speichern.');
   reset($('offerMail'));
   mailSession=new AbortController();
   const current=$('livePDF')?.checked;
   const {file,customer}=await buildFiles('offer',new Date(),current);
   must(current||['first_name','last_name','company','name','formal'].every(k=>customer[k]===o.customer[k]),'Kundenname oder Anrede geändert. Bitte den aktuellen Kundenstand für das PDF wählen und prüfen.');
   prepareOfferMail({o,customer,file,area,status,button,downloadFile,signal:mailSession.signal,reset});
 });
 if(!d.open)d.showModal();
}

function offerMessage(o,c){
 const clean=v=>String(v??'').replace(/[\r\n\t]+/g,' ').trim();
 const to=c.email?.trim(),no=clean(o.quote_no),project=clean(o.title);
 const email=document.createElement('input');email.type='email';email.value=to||'';
 must(to&&email.validity.valid&&email.value===to&&!/[?&#%,;:\s]/.test(to),'Bitte im Kundenstamm eine gültige einzelne E-Mail-Adresse eintragen.');
 must(no,'Bitte zuerst die Angebotsnummer ergänzen.');
 const {greeting,email:message,questions,closing,team}=offerWording(o,c);
 const subject='Angebot '+no+' – '+project;
 const body=[greeting,message,questions,closing+'\r\n'+team].join('\r\n\r\n');
 const href='mailto:'+encodeURIComponent(to).replace('%40','@')+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
 return {to,subject,body,href};
}
function prepareOfferMail({o,customer,file,area,status,button,downloadFile,signal,reset}){
 const {to,subject,body,href}=offerMessage(o,customer);
 const app=desktop?'Outlook':'Apple Mail';
 const changed=['email','name','first_name','formal','address'].some(k=>customer[k]!==o.customer[k]);
 const preview=document.createElement('div');preview.className='mail-preview';
 const info=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;preview.append(node);};
 if(changed)info('strong','Kundenstamm und gespeicherter Angebotsstand weichen ab. Empfänger und Anschrift im PDF abgleichen.');
 info('p','An '+to+' · '+subject);
 info('p',body);
 info('strong',(o.valuation.total==null?'Entwurf · ':'')+file.name);
 info('p','PDF speichern und prüfen. „Nachricht öffnen“ startet das Standard-Mailprogramm. In '+app+' nur dieses PDF von Hand anhängen. Empfänger, Betreff und Text prüfen und selbst senden.');
 area.append(preview);
 const download=button('Angebots-PDF speichern',async()=>{o=await downloadFile(file,'offer');});
 download.id='mailDownload';
 const review=document.createElement('label');
 review.className='checkline mail-preview';
 review.innerHTML='<input type="checkbox" id="reviewMail">Empfänger und Kunden-PDF geprüft';
 area.append(review);
 const question=document.createElement('div');question.className='mail-preview';question.hidden=true;
 question.innerHTML='<strong>Wurde das Angebot versendet?</strong><p>Nur bei tatsächlichem Versand mit Ja bestätigen. Bei Abbruch, Fehler oder Warten im Postausgang Nein wählen.</p>';
 function ask(){
   if(signal.aborted)return;
   question.hidden=false;
   yes.disabled=navigator.onLine===false;
   status.textContent=yes.disabled?'Offline. Bitte den Versand später prüfen. Der Status bleibt unverändert.':'';
   question.scrollIntoView({block:'nearest'});
 }
 const open=button('Nachricht öffnen',()=>{
   // mailto has no reliable success event. Only the explicit answer can change the status.
   question.hidden=true;
   const link=document.createElement('a');link.href=href;link.click();
   ask();
 });
 open.id='mailOpen';open.disabled=true;
 let share,shortcut;
 const payload={files:[file],title:subject,text:body};
 if(navigator.share&&navigator.canShare?.(payload)){
   info('p','Alternativ PDF mit Text teilen, '+app+' auswählen und die Empfängeradresse selbst einsetzen. Fehlende Angaben aus der Vorschau ergänzen.');
   share=button('PDF mit Text teilen',async()=>{
     question.hidden=true;
     await navigator.share(payload);
     ask();
   });
   share.disabled=true;
   if(!desktop){
     const handoff={files:[file],text:JSON.stringify({format:'freiraum-mail-v1',to,subject,body})};
     if(navigator.canShare(handoff)){
       info('p','iPad-Test · Nur den eingerichteten Freiraum-Kurzbefehl wählen. Die Textdaten enthalten Empfänger und Betreff. Vor dem Versand Anhang und doppelte Signatur prüfen.');
       shortcut=button('An Kurzbefehl übergeben',async()=>{
         question.hidden=true;
         await navigator.share(handoff);
         ask();
       });
       shortcut.id='shortcutShare';shortcut.disabled=true;
     }
   }
 }
 review.onchange=()=>{
   open.disabled=!$('reviewMail').checked;if(share)share.disabled=open.disabled;if(shortcut)shortcut.disabled=open.disabled;
   question.hidden=true;
   if(!open.disabled)open.scrollIntoView({block:'nearest'});
 };
 area.append(question);
 const yes=button('Ja, versendet',async()=>{
   must(navigator.onLine!==false,'Offline. Status unverändert.');
   must(S.order===o&&$('reviewMail').checked&&!question.hidden,'Bitte das Angebot erneut prüfen.');
   S.order={...o,processing_status:'sent'};
   try{await persist(false);}catch(error){S.order=o;throw error;}
   reset();render();openDelivery();$('jobResult').textContent='Angebot versendet · Status gespeichert.';
 });
 yes.id='mailYes';
 const no=button('Nein',()=>{reset();status.textContent='Status unverändert.';});
 no.id='mailNo';question.append(yes,no);
 window.addEventListener('focus',()=>{if(!question.hidden)ask();},{signal});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!question.hidden)ask();},{signal});
 window.addEventListener('offline',()=>{if(!question.hidden)ask();},{signal});
 area.scrollIntoView({block:'nearest'});
}
