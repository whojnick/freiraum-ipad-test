const uuid=()=>crypto.randomUUID();
const iso=()=>new Date().toISOString();
// Keep the stored r5 keys so that historical revisions can be restored unchanged.
const processingLabels=Object.freeze({open:'In Bearbeitung',complete:'Vollständig',sent:'Angebot versendet',completed:'Abgeschlossen'});
const processingLabel=o=>processingLabels[o.processing_status];
const blank=()=>({format:'freiraum-2.0',version:2,customers:[],orders:[],history:[],trash:[],books:{},active:{},settings:{fa:0,far:0,vlies_waste:45,variant_limit:3,pauschalen:[],fabrics:[],foam_articles:[]}});
const currentSlot='Erfassung';
const categories=['Polsterungen','Bodenbeläge','Vorhänge','Beschattungen'];
const desktop=new URLSearchParams(location.search).has('desktop') && location.hostname==='127.0.0.1';
const database=desktop?null:new Promise((resolve,reject)=>{
  const req=indexedDB.open('Freiraum 4.0 r2 Beta '+new URL('./',location.href).pathname,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('records');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(Error('Lokaler Speicher nicht verfügbar.'));
});
async function recoveryState(){
  if(desktop){
    const r=await fetch('./bestand/'+encodeURIComponent('Rücksicherung'),{cache:'no-store'});
    must(r.ok,'Lokale Rückkehrkopie nicht erreichbar.');
    return (await r.json()).state;
  }
  const db=await database;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records'),read=tx.objectStore('records').get('Rücksicherung');
    tx.oncomplete=()=>resolve(read.result);
    tx.onabort=()=>reject(Error('Lokale Rückkehrkopie konnte nicht gelesen werden.'));
  });
}
let tabletVersion=0;
const tabletChanges=!desktop&&typeof BroadcastChannel==='function'?new BroadcastChannel('Freiraum 4.0 r2 Beta '+new URL('./',location.href).pathname):null;
if(tabletChanges)tabletChanges.onmessage=()=>{tabletVersion++;};
async function transact(mutate,remember=false){
  if(desktop){
    const endpoint='./bestand/'+encodeURIComponent(currentSlot);
    const response=await fetch(endpoint,{cache:'no-store'});
    if(!response.ok)throw Error('Windows-Datenbestand nicht erreichbar.');
    const {state,revision}=await response.json();
    const data=state??blank();
    if(!mutate)return data;
    const result=mutate(data);
    const saved=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:data,revision,remember})});
    if(!saved.ok)throw Error(saved.status===409?'Datenbestand inzwischen geändert. Bitte neu laden.':remember?'Wiederherstellung fehlgeschlagen. Freien Speicherplatz prüfen. Bisheriger Bestand und Rückkehrkopie bleiben erhalten.':'Speichern auf Windows fehlgeschlagen.');
    return result;
  }
  const db=await database;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records',mutate?'readwrite':'readonly');
    const store=tx.objectStore('records'),key=currentSlot,request=store.get(key);
    let result,reason;
    request.onsuccess=()=>{
      const state=request.result||blank();
      try{
        if(remember&&mutate)store.put(state,'Rücksicherung');
        result=mutate?mutate(state):state;
        if(mutate){
          // Keep a tablet snapshot transferable to the existing Windows endpoint.
          if(state.photos?.length)must(new Blob([JSON.stringify({state,revision:Number.MAX_SAFE_INTEGER})]).size<=128000000,
            'Der Bestand überschreitet mit diesen Daten die Windows-Grenze von 128 MB. Auswahl verkleinern.');
          store.put(state,key);
        }
      }catch(e){reason=e;tx.abort();}
    };
    tx.oncomplete=()=>{
      if(mutate){tabletVersion++;tabletChanges?.postMessage('changed');}
      resolve(result);
    };
    tx.onabort=()=>reject(reason||Error('Lokale Speicheraktion fehlgeschlagen. Letzter vollständiger Stand erhalten.'));
  });
}
function must(ok,text){if(!ok)throw Error(text);}
const validId=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const validRev=r=>Number.isSafeInteger(r)&&r>=1;
function revision(old,raw){must((old?.revision||0)===(raw.revision||0),'Konflikt: Ein anderer Stand wurde gespeichert. Eingaben notieren und Angebot oder Kunde erneut öffnen.');}
function validTime(value){return typeof value==='string'&&Number.isFinite(Date.parse(value));}
function customerName(c){
  return [c.company,[c.first_name,c.last_name].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
}
function customerOK(c){
  must(c&&(c.title===undefined||typeof c.title==='string')&&(c.formal===undefined||typeof c.formal==='boolean'),'Titel oder Formal-Kennzeichen ungültig.');
  must(c&&validId(c.id)&&validRev(c.revision)&&validTime(c.created)&&validTime(c.updated)&&['name','number','address','email','phone'].every(k=>typeof c[k]==='string')&&c.name.trim(),'Kundendaten unvollständig.');
  const fields=['first_name','last_name','company'];
  if(fields.some(k=>Object.hasOwn(c,k))){
    must(fields.every(k=>typeof c[k]==='string')&&(c.last_name.trim()||c.company.trim())&&
      c.name===customerName(c),'Getrennte Kundennamen oder Firma prüfen.');
  }
}
function orderOK(o,s){
  if('fabric_order' in o)must(Array.isArray(o.fabric_order)&&o.fabric_order.every(k=>typeof k==='string'),'Stoffreihenfolge prüfen.');
  must([undefined,"pending","complete"].includes(o?.delivery),"Übergabestatus ungültig.");
  must(o&&validId(o.id)&&validRev(o.revision)&&validId(o.customer_id)&&typeof o.title==='string'&&o.title.trim()&&['FA','FaR'].includes(o.billing)&&Object.hasOwn(processingLabels,o.processing_status)&&typeof o.processing_status==='string','Kunde, Bezeichnung und gültige Angebotsdaten erforderlich.');
  must(validTime(o.created)&&validTime(o.updated)&&['quote_no','order_no','category','default_category','remark','customer_no'].every(k=>typeof o[k]==='string'),'Angebotskopf oder Speicherdatum ungültig.');
  if(o.previous_customers!==undefined){
    must(Array.isArray(o.previous_customers),'Historische Kundenstände ungültig.');
    o.previous_customers.forEach(customerOK);
  }
  customerOK(o.customer);must(o.customer_id===o.customer.id,'Historische Kundenzuordnung ungültig.');
  Rooms.validate(o.rooms);
  validateOrderSources(o,s);
  must(Array.isArray(o.keep_fields)&&o.keep_fields.every(k=>typeof k==='string'&&(/^[a-z_]+(?:\.[a-z_]+)?$/.test(k)||['nose_length2_cm','nose_width2_cm'].includes(k))&&!/(?:constructor|prototype|__proto__)/.test(k)),'Ungültige Übernahmefelder.');
  must(Array.isArray(o.items)&&Array.isArray(o.work_areas)&&o.work_areas.every(a=>validId(a.id)&&categories.includes(a.category)&&typeof a.name==='string'),'Arbeitsbereich ungültig.');
  const areas=new Set(o.work_areas.map(a=>a.id)),ids=new Set();let seq=0,total=0;
  must(areas.size===o.work_areas.length,'Doppelter Arbeitsbereich.');
  for(const p of o.items){
    must(validId(p.id)&&!ids.has(p.id)&&Number.isSafeInteger(p.seq)&&p.seq>seq&&areas.has(p.area_id)&&typeof p.label==='string'&&typeof p.allow_rotation==='boolean','Position, Reihenfolge oder Bereich ungültig.');
    must(p.fabric&&typeof p.fabric.name==='string'&&typeof p.fabric.id==='string'&&typeof p.work==='string'&&typeof p.remark==='string','Material oder Positionsangabe ungültig.');
    if(p.fabric.mode==='provided')must(typeof p.fabric.provided_ref==='string'&&p.fabric.provided_ref.trim(),'Bezeichnung der bereitgestellten Bahn fehlt.');
    for(const [flag,keys] of [['backrest',['top_cm','bottom_cm']]])
      if(p[flag])must(keys.every(k=>/^\d{1,2}(?:[.,]\d{1,2})?$/.test(String(p[k]))),'Sonderform-Maße ungültig.');
    Freiraum.validate(p);ids.add(p.id);seq=p.seq;total+=Number(p.quantity);
    for(const dir of ['nose_length','nose_width']){
      const second=p[dir+'2_cm'];
      if(second!=null&&second!=='')must(p.nose&&p[dir]&&/^\d{1,2}(?:[.,]\d{1,2})?$/.test(String(second)),'Weiteres Polsternasenmaß ungültig.');
      const v=p[dir+'_cm'];
      if(p.nose&&p[dir]&&v!=null&&v!=='')must(/^\d{1,2}(?:[.,]\d{1,2})?$/.test(String(v)),'Polsternasenmaß ungültig.');
    }
    for(const k of ['length','width','quantity','plate_thickness','foam_height','allowance'])must(Number.isFinite(p[k]),'Ungültiges Positionsmaß.');
  }
  must(total<=2000,'Höchstens 2.000 Teile pro Angebot.');
  for(const field of ['fabric_overrides','cut_choices'])must(o[field]&&typeof o[field]==='object'&&!Array.isArray(o[field]),'Zuschnittdaten fehlen.');
  for(const n of Object.values(o.fabric_overrides))must(Number.isFinite(n)&&n>=.001&&n<=1000,'Bestelllänge ungültig.');
  for(const v of Object.values(o.cut_choices))must(v&&['id','input_key','canonical'].every(k=>typeof v[k]==='string'),'Variantenwahl ungültig.');
}
function validateState(state){
  must(state?.format==='freiraum-2.0'&&state.version===2&&['customers','orders','trash'].every(k=>Array.isArray(state[k])),'Unbekanntes Sicherungsformat.');
  validateArchive(state);
  validatePhotos(state);
  const ids=new Set();
  for(const c of state.customers){customerOK(c);must(!ids.has(c.id),'Doppelte Kundenkennung.');ids.add(c.id);}
  for(const o of state.orders){orderOK(o,state);must(!ids.has(o.id)&&state.customers.some(c=>c.id===o.customer_id),'Ungültige Angebotszuordnung.');ids.add(o.id);}
  const gone=new Set();
  for(const r of state.trash){must(!gone.has(r.id)&&((r.kind==='order'&&state.orders.some(o=>o.id===r.id))||(r.kind==='customer'&&state.customers.some(c=>c.id===r.id))),'Papierkorb ungültig.');gone.add(r.id);}
}
// The edit baseline must survive a refresh of the customer list or catalogs.
// Check inside the same IndexedDB transaction / SQLite compare-and-swap.
let openedOrder=null;
const listedRecords=new Map();
const conflictText='Konflikt: Ein anderer Stand wurde gespeichert. Eingaben notieren und Angebot oder Kunde erneut öffnen.';
function requireCurrent(record,expected){
  must(JSON.stringify(record)===expected,conflictText);
}
function requireOpenOrder(state,id){
  const found=state.orders.find(o=>o.id===id);
  must(found&&!state.trash.some(x=>x.id===id),conflictText);
  requireCurrent(found,openedOrder);
}
async function localRequest(path,raw,expected){
  if(path==='/api/shutdown'&&desktop){const res=await fetch('./beenden',{method:'POST',body:'{}'});must(res.ok,'Beenden fehlgeschlagen.');return {};}
  if(raw===undefined){
    const s=await transact();
    if(path.startsWith('/api/catalog/'))return selectableRecords(s.books[path.slice(13)]);
    if(path.startsWith('/api/fleece/'))return s.books[path.slice(12)]?.fleece??null;
    if(path.startsWith('/api/order/')){const o=s.orders.find(o=>o.id===path.slice(11));must(o,'Angebot fehlt.');openedOrder=JSON.stringify(o);return o;}
    must(path==='/api/bootstrap','Unbekannte Ansicht.');
    listedRecords.clear();
    for(const row of [...s.orders,...s.customers])listedRecords.set(row.id,JSON.stringify(row));
    const trash=s.trash.map(r=>{
      const c=s.customers.find(c=>c.id===r.id),o=s.orders.find(o=>o.id===r.id);
      const references=c?s.orders.filter(o=>o.customer_id===c.id).map(o=>o.title):[];
      if(c&&s.orders.some(o=>o.customer_id===c.id||o.previous_customers?.some(h=>h.id===c.id)))references.push('Gespeicherte Angebotshistorie');
      return {...r,name:c?.name??o.title,linked:c?references:['Kunde · '+o.customer.name,...o.work_areas.map(a=>a.name),...(o.rooms||[]).map(r=>'Raum '+r.name),...o.items.map(p=>'Position '+p.seq)]};
    });
    return {books:s.books,customers:s.customers.slice().sort((a,b)=>a.name.localeCompare(b.name,'de')),orders:s.orders.map(o=>({...o,steps:o.items.length})).sort((a,b)=>b.updated.localeCompare(a.updated)),trash,settings:s.settings,categories:categories,sources:{versions:s.active,folders:{},latest:{},log:(s.importlog??[]).slice().reverse()},data_path:desktop?'Windows':'Tablet'};
  }
  const result=await transact(s=>{
    const gone=id=>s.trash.some(x=>x.id===id);
    if(path==='/api/settings'){requireCurrent(s.settings,JSON.stringify(S.defaults));validateSettings(raw);s.settings=structuredClone(raw);return raw;}
    if(path==='/api/recycle'){
      must(['order','customer'].includes(raw.kind)&&['remove','restore'].includes(raw.action),'Papierkorbaktionen prüfen.');
      must(s[raw.kind==='order'?'orders':'customers'].some(x=>x.id===raw.id),'Eintrag fehlt.');
      requireCurrent(s[raw.kind==='order'?'orders':'customers'].find(x=>x.id===raw.id),listedRecords.get(raw.id));
      must(gone(raw.id)===(raw.action==='restore'),conflictText);
      s.trash=s.trash.filter(x=>x.id!==raw.id);if(raw.action==='remove')s.trash.push({kind:raw.kind,id:raw.id});return {ok:true};
    }
    if(['/api/customer','/api/customer/update'].includes(path)){
      const old=s.customers.find(c=>c.id===raw.id);
      if(path.endsWith('/update'))must(old&&!gone(old.id),'Kunde fehlt oder liegt im Papierkorb.');
      if(old)requireCurrent(old,JSON.stringify(expected));
      revision(old,raw);const c={...raw,id:old?.id||uuid(),revision:1+(old?.revision||0),created:old?.created||iso(),updated:iso()};
      customerOK(c);if(old)Object.assign(old,c);else s.customers.push(c);return old||c;
    }
    must(path==='/api/order','Unbekannte Aktion.');
    const old=s.orders.find(x=>x.id===raw.id),c=s.customers.find(x=>x.id===raw.customer_id);
    must(c&&!gone(raw.id)&&(!gone(c.id)||old?.customer_id===c.id),'Kunden auswählen oder Papierkorb prüfen.');
    if(raw.id)requireOpenOrder(s,raw.id);
    if(c&&old?.customer_id!==c.id)requireCurrent(c,JSON.stringify(S.customers.find(x=>x.id===c.id)));
    revision(old,raw);
    if(old&&old.customer_id!==c.id)must(raw.confirm_customer===c.id,'Kundenwechsel bestätigen.');
    const historical=old?.customer_id===c.id?old.customer:c;
    const o={...structuredClone(raw),id:old?.id||uuid(),revision:1+(old?.revision||0),customer:structuredClone(historical),customer_no:historical.number,created:old?.created||iso(),updated:iso()};
    o.previous_customers=old?.previous_customers||[];
    if(old&&old.customer_id!==c.id)o.previous_customers=[...o.previous_customers,structuredClone(old.customer)];
    delete o.confirm_customer;
    o.discount=String(o.discount??'0.00');
    o.fabric_order=[...new Set(Freiraum.orderedFabrics(o,old||null).map(Freiraum.fabricIdentity))];
    orderOK(o,s);
    o.valuation=valueOrder(o,s.books);
    if(Number(o.discount)>0 && o.valuation.total==null && old?.discount!==o.discount)throw Error('Rabatt und vollständige Bruttosumme prüfen.');
    s.history.push(structuredClone(o));
    if(old)s.orders[s.orders.indexOf(old)]=o;else s.orders.push(o);
    validatePhotos(s);return o;
  });
  if(path==='/api/order')openedOrder=JSON.stringify(result);
  if(result?.id)listedRecords.set(result.id,JSON.stringify(result));
  return result;
}
