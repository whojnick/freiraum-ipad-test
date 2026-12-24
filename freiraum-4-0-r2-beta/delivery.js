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
 return bytes(JSON.stringify({format:'freiraum-auftrag-4-0-r2-beta',payload,sha256:await digest(payload)}));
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
 must(['freiraum-auftrag-4-0-r1','freiraum-auftrag-4-0-r2-beta'].includes(env.format)&&typeof env.payload==='string'&&env.sha256===await digest(env.payload),'Bitte eine gültige Datei aus 4.0 r1 oder 4.0 r2 Beta auswählen. Frühere Bestände in der zugehörigen Version öffnen.');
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
function outputBlocked(o,kind){
 return ['offer','bundle'].includes(kind)&&o.section2&&o.valuation?.total==null||
   ['offer','bundle','fabric','survey','materials'].includes(kind)&&o.items.some(p=>p.r1?Freiraum.missing(p):Freiraum.secondNose(p));
}
async function savedOutput(kind){
 const state=await transact(),data=jobData(state,S.order.id),o=data.order;
 requireOpenOrder(state,o.id);
 must(S.order.revision===o.revision,'Das Angebot wurde geändert. Bitte neu öffnen.');
 must(!Rooms.onlyFloor(o)||['job','pictures'].includes(kind),'Bodenbelag ist nur als Raumaufmaß verfügbar.');
 must(!outputBlocked(o,kind),'Berechnung offen. Kalkulation und Zuschnitt prüfen.');
 must(kind==='job'||o.delivery==='complete','Bitte zuerst den Status speichern.');
 if(kind==='offer'||kind==='bundle'){
   const c=data.customer;
   must(c&&c.name?.trim()&&!state.trash.some(x=>x.id===c.id),'Aktueller Kunde fehlt oder liegt im Papierkorb. Bitte die Zuordnung im Kundenstamm prüfen.');
   must(c.address==null||typeof c.address==='string','Anschrift im Kundenstamm prüfen.');
 }
 if(kind==='offer')data.mailTemplates=state.mailTemplates;
 return data;
}
async function buildFiles(kind,now=new Date()){
 const data=await savedOutput(kind),o=data.order;
 const customerOrder={...o,customer:data.customer};
 const pages=kind==='offer'?[]:null;
 const {root,name:filename}=outputNames(kind==='offer'?customerOrder:o,now);
 const files=[],all=kind==='bundle',wanted=k=>all||kind===k;
 const add=(folder,name,ext,body)=>files.push({path:root+folder+'/'+filename(name)+'.'+ext,body});
 const errors=[];
 if(wanted('job'))add('04_Datenübergabe','Datenübergabe','freiraum',await jobBytes(data));
 if(wanted('pictures'))for(const [i,p] of data.photos.filter(p=>!p.room_id&&!p.position_id).entries())add('02_Werkstatt/Fotos','Foto_'+String(i+1).padStart(3,'0'),'jpg',base64Bytes(p.jpeg));
 if(wanted('offer')){
   if(o.items.some(Freiraum.needsFabric))errors.push('Angebot fehlt · Stoff nicht zugeordnet.');
   else add('01_Angebot','Angebot','pdf',await offerPDF(customerOrder,pages));
 }
 if(wanted('plates')){
   if(o.items.some(p=>p.plate_mode==='new'))add('02_Werkstatt','Platten','pdf',await platesPDF(o));
   else errors.push('Keine neuen Platten.');
 }
 if(['bundle','fabric','survey','materials'].includes(kind)){
   const groups=await outputGroups(o);
   if(o.section2&&groups.some(g=>g.items.some(Freiraum.needsStrips)&&(!g.chosen||!g.q.valid))&&(wanted('fabric')||wanted('materials')))
     throw Error('Bodenstreifen offen. Variante und Reserve prüfen.');
   if(wanted('fabric')){
     if(o.section2&&groups.some(g=>!g.chosen||!g.q.manual||!g.q.valid))
       throw Error('Zuschnitt noch bestätigen. Variante und Stoffmenge prüfen.');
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
 return {files,pages,errors,customer:data.customer,file:new File([multi?zip([...folders,...files]):files[0].body],name,{type})};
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
   if(!all){
     const direct=files.map(({path,body})=>({path:path.split('/').at(-1),body}));
     // Check the whole selection before writing any file, including photo selections.
     for(const file of direct)await ensureFreeName(folder,file.path);
     await writeOutputFiles(folder,direct);
     return;
   }
   try{await folder.getDirectoryHandle(root);throw Error('Ordner existiert bereits. Ausgabe erneut auswählen.');}
   catch(e){if(e.name!=='NotFoundError')throw e;}
   const target=await folder.getDirectoryHandle(root,{create:true});
   for(const path of outputFolders){
     let dir=target;
     for(const part of path.split('/'))dir=await dir.getDirectoryHandle(part,{create:true});
   }
   await writeOutputFiles(folder,files);
 };
 return navigator.locks?navigator.locks.request('freiraum-output-'+root,save):save();
}
async function ensureFreeName(dir,name){
 try{await dir.getFileHandle(name);}
 catch(e){if(e.name==='NotFoundError')return;throw e;}
 throw Error('Datei existiert bereits. Neue Ausgabe erzeugen.');
}
async function writeOutputFiles(folder,files){
 for(const {path,body} of files){
   let dir=folder;const segments=path.split('/'),name=segments.pop();
   for(const segment of segments)dir=await dir.getDirectoryHandle(segment,{create:true});
   await ensureFreeName(dir,name);
   const h=await dir.getFileHandle(name,{create:true});
   must((await h.getFile()).size===0,'Datei existiert bereits. Neue Ausgabe erzeugen.');
   const stream=await h.createWritable();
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
// Use the very page images embedded in the PDF, including on browsers that force PDF downloads.
function showOfferPages(pages){
 must(pages.length&&pages.every(Boolean),'Vorschau nicht verfügbar.');
 const preview=document.createElement('dialog'),close=document.createElement('button');
 preview.className='offer-preview';preview.setAttribute('aria-label','Angebot ansehen');
 close.textContent='Schließen';close.onclick=()=>preview.close();preview.append(close);
 const urls=pages.map((page,i)=>{
   const img=new Image();img.alt='Angebot · Seite '+(i+1);
   const url=URL.createObjectURL(page);img.src=url;preview.append(img);return url;
 });
 const release=()=>{urls.forEach(url=>URL.revokeObjectURL(url));preview.remove();};
 preview.onclose=release;document.body.append(preview);
 try{preview.showModal();}catch(e){release();throw e;}
}
function openDelivery(){
 let o=S.order;
 const d=$('delivery'),complete=o.delivery==='complete';
 const floor=Rooms.onlyFloor(o);
 const options=Object.keys(docTypes).filter(k=>k==='job'||complete&&(!floor||k==='pictures'));

 const messages=materialNotes(o).filter(m=>m.startsWith('Kunden-PDF gesperrt')||m.startsWith('Pos. '));
 if(!floor&&o.section2&&outputBlocked(o,'offer'))messages.push('Berechnung offen. Kalkulation und Zuschnitt prüfen.');
 if(!floor&&!outputBlocked(o,'offer')&&o.valuation.total==null)messages.push('Kalkulation offen. Das Angebot wird als Entwurf gekennzeichnet.');
 d.innerHTML=`<div class="dialoghead"><h2 id="deliveryTitle">Übergabe &amp; Ausgabe</h2><button id="endDelivery">Schließen</button></div>
 <div class="dialogbody"><strong>${esc(o.customer.name)} · ${esc(o.title)}</strong>
 <label>Übergabestatus<select id="jobStatus"><option value="pending">Benötigt Nachbearbeitung</option><option value="complete">Vollständig</option></select></label>
 <div class="actions"><button id="saveStatus" disabled>Status speichern</button></div>
 ${messages.map(note).join('')}
 <div class="actions">${options.map(k=>`<button aria-pressed="false" data-output="${k}" ${outputBlocked(o,k)||k==='offer'&&o.items.some(Freiraum.needsFabric)?'disabled':''}>${docTypes[k]}</button>`).join('')}${complete&&!floor?`<button id="offerMail" aria-pressed="false" ${outputBlocked(o,'offer')||o.items.some(Freiraum.needsFabric)?'disabled':''}>Angebot per E-Mail</button>`:''}</div>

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
   must(!dirty(),'Bitte zuerst den Status speichern.');reset(b);status.textContent='Ausgabe wird erstellt …';
   const kind=b.dataset.output;
   const version=tabletVersion;
   const {file,files,errors,pages,customer}=await buildFiles(kind);
   const checkCurrent=async()=>{
     if(kind!=='offer'&&kind!=='bundle')return;
     const latest=await savedOutput(kind);
     must(JSON.stringify(latest.customer)===JSON.stringify(customer),'Kundenstamm geändert. Bitte die Ausgabe erneut auswählen.');
   };
   status.textContent=errors.join(' ');
   if(kind==='offer')button('Angebot ansehen',async()=>{
     await checkCurrent();showOfferPages(pages);
   });
   if(typeof window.showDirectoryPicker==='function'){

     let preferred=await outputPreference().catch(()=>null);
     const hint=document.createElement('div');hint.className='smalltext';
     hint.hidden=true;area.append(hint);
     button('In Zielordner ablegen',async()=>{
       let folder;
       if(preferred){
         try{folder=await window.showDirectoryPicker({id:'freiraum-output',startIn:preferred,mode:'readwrite'});}
         catch(e){
           if(e.name==='AbortError')throw e;
           preferred=null;
           status.textContent='Vorauswahl nicht verfügbar. Bitte erneut auf „In Zielordner ablegen“ klicken und den Ordner wählen.';return;
         }
       }else{
         try{folder=await window.showDirectoryPicker({id:'freiraum-output',mode:'readwrite'});}
         catch(e){if(e.name==='AbortError')throw e;throw Error('Kein Zugriff auf den Zielordner. Bitte Auswahl und Berechtigung prüfen.');}
       }
       await checkCurrent();
       try{await outputPreference(folder);preferred=folder;hint.hidden=true;}
       catch{preferred=null;hint.hidden=false;hint.textContent='Der Browser konnte die Ordnerauswahl nicht dauerhaft speichern. Bei der nächsten Ausgabe erneut auswählen.';}
       status.textContent='Dateien werden abgelegt …';
       try{
         const bundle=kind==='bundle';
         await storeTree(folder,files,bundle);
         const target=(folder.name||'Zielordner')+(bundle?'/'+files[0].path.split('/')[0]:'');
         status.textContent=(files.length===1?'Datei':files.length+' Dateien')+' geprüft in '+target+'. '+errors.join(' ');
       }
       catch(e){throw Error('Ablage unvollständig. Bereits geschriebene Dateien prüfen. '+e.message);}
     });
   }else button('In Zielordner ablegen',async()=>{
     let share=false;
     try{share=!!navigator.share&&navigator.canShare?.({files:[file]});}catch{}
     if(share){
       if(desktop)await checkCurrent();
       else must(version===tabletVersion,'Daten geändert. Bitte die Ausgabe erneut auswählen.');
       try{await navigator.share({files:[file]});}
       catch(e){if(e.name==='AbortError'){status.textContent='Übergabe abgebrochen oder Ergebnis offen. Ablage nicht bestätigt.';return;}throw e;}
       status.textContent='An das System übergeben. Ablage nicht bestätigt. '+errors.join(' ');
     }else{
       await checkCurrent();
       status.textContent='Ablage nicht bestätigt. Bitte die heruntergeladene Datei prüfen. '+errors.join(' ');
       await downloadFile(file,kind);
       if(!status.textContent.startsWith('Download'))status.textContent='Download angefordert. '+status.textContent;
     }
   });
   status.scrollIntoView({block:'nearest'});
 }));
 const mail=$('offerMail');
 if(mail&&!mail.disabled){
   // Web Share on iPad must be invoked directly in the tap handler.
   // A concurrent tablet write invalidates the prepared handoff before the next tap.
   let prepared,failed;
   const prepare=async()=>{
     const version=tabletVersion;
     const data=await savedOutput('offer'),order={...data.order,customer:data.customer};
     const message=offerMessage(order,order.customer,data.mailTemplates);
     must(!order.items.some(Freiraum.needsFabric),'Angebot fehlt · Stoff nicht zugeordnet.');
     return {version,order,message,pdf:await offerPDF(order),revision:order.revision};
   };
   if(!desktop&&navigator.share){
     mail.disabled=true;
     prepare().then(value=>{prepared=value;},error=>{failed=error;}).finally(()=>{mail.disabled=false;});
   }
   mail.onclick=()=>task(async()=>{
     reset();
     must(!dirty(),'Bitte zuerst den Status speichern.');
     reset(mail);
     if(failed)throw failed;
     const {message,pdf,revision,order,version}=prepared||await prepare();
     must(desktop||version===tabletVersion,'Daten geändert. Bitte die Ausgabe neu öffnen.');
     must(S.order===o&&revision===o.revision,'Bitte das Angebot neu öffnen.');
     const file=new File([pdf],outputNames(order,new Date()).name('Angebot')+'.pdf',{type:'application/pdf'});
     const {to,subject,body,href}=message;
     const handoff={files:[file],text:JSON.stringify({format:'freiraum-mail-v1',to,subject,body})};
     const share={files:[file],title:subject,text:body};
     const tablet=!desktop&&navigator.share;
     const android=/Android/i.test(navigator.userAgent);
     const payload=tablet&&(!android&&navigator.canShare?.(handoff)?handoff:navigator.canShare?.(share)?share:null);
     let result='';
     if(payload){
       try{
         await navigator.share(payload);
         result='An das System übergeben.';
       }catch(error){
         // The share sheet can return AbortError even after the shortcut ran.
         // Do not retry, infer a send, or skip the user's status decision.
         if(error.name!=='AbortError')throw error;
         result='Ergebnis der Übergabe offen.';
       }
     }else{
       o=await downloadFile(file,'offer');
       prepared=null;
       const link=document.createElement('a');link.href=href;link.click();
     }
     mailSession=new AbortController();
     confirmOfferMail({o,message,file,area,status,button,result,signal:mailSession.signal,reset});
   });
 }
 if(!d.open)d.showModal();
}

// Templates belong to the device's full state, never to the quote or its exchange file.
const mailFields=['formalGreeting','personalGreeting','formalText','personalText'];
const mailTokens=['Vorname','Nachname','Name','Firma','Projekt'];
function standardMail(){
 const result={};
 for(const formal of [true,false]){
   const prefix=formal?'formal':'personal';
   const words=offerWording({title:'{Projekt}'},{formal,first_name:formal?'{Name}':'{Vorname}'});
   result[prefix+'Greeting']=words.greeting;
   result[prefix+'Text']=[words.email,words.questions,words.closing+'\n'+words.team].join('\n\n');
 }
 return result;
}
function validateMailTemplates(values){
 must(dictionary(values),'E-Mail-Einstellungen ungültig.');
 for(const key of mailFields){
   const value=values[key];
   must(typeof value==='string'&&value.trim(),'Bitte beide Anreden und E-Mail-Texte ausfüllen.');
   const rest=value.replace(/\{([^{}]*)\}/g,(token,k)=>{
     must(mailTokens.includes(k),'Unbekannter Platzhalter '+token);
     return '';
   });
   must(!/[{}]/.test(rest),'Unvollständiger Platzhalter. Bitte die Klammern prüfen.');
 }
}
function mailBody(o,c,values=standardMail()){
 const fallback=offerWording(o,c);
 validateMailTemplates(values);
 const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
 const first=clean(c.first_name),last=clean(c.last_name);
 const fields={Vorname:first,Nachname:last,Name:[first,last].filter(Boolean).join(' '),Firma:clean(c.company),Projekt:clean(o.title)};
 const expand=text=>text.replace(/\{([^{}]+)\}/g,(token,key)=>{
   must(fields[key],'Angabe für '+token+' fehlt. Bitte Kundenstamm oder E-Mail-Text prüfen.');
   return fields[key];
 }).replace(/\r\n?|\n/g,'\r\n');
 const prefix=c.formal?'formal':'personal',greeting=values[prefix+'Greeting'];
 // Preserve the r2 company-only salutation when the standard wording is selected.
 const line=c.formal&&!fields.Name&&greeting===standardMail().formalGreeting?fallback.greeting:expand(greeting);
 return line+'\r\n\r\n'+expand(values[prefix+'Text']);
}
async function editMailTemplates(){
 const state=await transact(),previous=JSON.stringify(state.mailTemplates);
 const initial=state.mailTemplates??standardMail();
 const dlg=document.createElement('dialog');
 dlg.id='mailEditor';dlg.setAttribute('aria-labelledby','mailTitle');
 dlg.innerHTML=`<div class="dialoghead"><h2 id="mailTitle">E-Mail bearbeiten</h2></div>
 <div class="dialogbody">
 <h3>Anreden</h3><div class="mailPair"><label>Formal<textarea id="formalGreeting" rows="2"></textarea></label>
 <label>Nicht formal<textarea id="personalGreeting" rows="2"></textarea></label></div>
 <h3>E-Mail-Texte</h3><div class="mailPair"><label>Formal<textarea id="formalText" rows="9"></textarea></label>
 <label>Nicht formal<textarea id="personalText" rows="9"></textarea></label></div>
 <div class="actions" role="group" aria-label="Platzhalter einfügen">${mailTokens.map(k=>'<button type="button" data-token="'+k+'">{'+k+'}</button>').join('')}</div>
 <div class="notice error" id="mailError" hidden role="alert"></div></div>
 <div class="dialogfooter"><button id="discardMail">Verwerfen</button><button id="saveMail" class="primary">Speichern</button></div>`;
 document.body.append(dlg);
 let field=$('formalGreeting');
 for(const key of mailFields){
   const input=$(key);input.value=initial[key];
   input.onfocus=()=>{field=input;};
 }
 dlg.oninput=()=>{S.mailDirty=true;};
 dlg.querySelectorAll('[data-token]').forEach(button=>button.onclick=()=>{
   field.setRangeText(button.textContent,field.selectionStart,field.selectionEnd,'end');field.focus();S.mailDirty=true;
 });
 dlg.oncancel=e=>{if(dlg.inert||S.mailDirty)e.preventDefault();};
 dlg.onclose=()=>{S.mailDirty=false;dlg.remove();};
 $('discardMail').onclick=()=>dlg.close();
 $('saveMail').onclick=async()=>{
   const next=Object.fromEntries(mailFields.map(k=>[k,$(k).value]));
   const error=$('mailError');
   dlg.inert=true;
   try{
     validateMailTemplates(next);
     await transact(s=>{
       must(JSON.stringify(s.mailTemplates)===previous,'E-Mail-Texte wurden inzwischen geändert. Eigene Eingaben sichern und das Fenster erneut öffnen.');
       s.mailTemplates=next;
     });
     dlg.close();
   }catch(e){error.hidden=false;error.textContent=e.message;error.scrollIntoView({block:'nearest'});}
   finally{dlg.inert=false;}
 };
 dlg.showModal();
}
function offerMessage(o,c,templates){
 const clean=v=>String(v??'').replace(/[\r\n\t]+/g,' ').trim();
 const to=c.email?.trim(),no=clean(o.quote_no),project=clean(o.title);
 const email=document.createElement('input');email.type='email';email.value=to||'';
 must(to&&email.validity.valid&&email.value===to&&!/[?&#%,;:\s]/.test(to),'Keine gültige einzelne E-Mail-Adresse im aktuellen Kundenstamm.');
 must(no,'Bitte zuerst die Angebotsnummer ergänzen.');
 must(typeof c.formal==='boolean'&&(c.formal||c.first_name?.trim())&&(c.first_name?.trim()||c.last_name?.trim()||c.company?.trim()),'Anrede oder Name im aktuellen Kundenstamm unvollständig.');
 const subject='Angebot '+no+' – '+project;
 const body=mailBody(o,c,templates);
 const href='mailto:'+encodeURIComponent(to).replace('%40','@')+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
 return {to,subject,body,href};
}
function confirmOfferMail({o,message,file,area,status,button,result,signal,reset}){
 const {to,subject,body}=message;
 const preview=document.createElement('div');preview.className='mail-preview';
 const info=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;preview.append(node);};
 info('p','An '+to+' · '+subject);
 info('p',body);
 info('strong',(o.valuation.total==null?'Entwurf · ':'')+file.name);
 area.append(preview);
 const question=document.createElement('div');question.className='mail-preview';question.hidden=true;
 question.innerHTML='<strong>Wurde das Angebot versendet?</strong>';
 function ask(){
   if(signal.aborted)return;
   question.hidden=false;
   yes.disabled=navigator.onLine===false;
   status.textContent=[result,yes.disabled?'Offline. Bitte den Versand später prüfen. Der Status bleibt unverändert.':''].filter(Boolean).join(' ');
   question.scrollIntoView({block:'nearest'});
 }
 area.append(question);
 const yes=button('Ja, versendet',async()=>{
   must(navigator.onLine!==false,'Offline. Status unverändert.');
   must(S.order===o&&!signal.aborted&&!question.hidden,'Bitte das Angebot erneut prüfen.');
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
 ask();
}
