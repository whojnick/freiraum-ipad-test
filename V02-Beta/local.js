'use strict';
const dummyFabric=(id,name,width)=>({id,name,width,patterned:false,pattern_status:'plain',rapport_kett:0,rapport_schuss:0,price_lfm:null,source:'Synthetischer Übungsartikel'});
const fabrics=[dummyFabric('farn','Teststoff Farn',160),dummyFabric('kies','Teststoff Kies',180),dummyFabric('moos','Teststoff Moos',140)];
function customFabric(id,width){
  const base=fabrics.find(f=>f.id===id);
  return dummyFabric('import-'+id+'-'+width,base.name+' · '+width+' cm',width);
}
const foams=[{id:'weich',name:'Testschaum Weich',source:'Synthetischer Übungsartikel'},{id:'fest',name:'Testschaum Fest',source:'Synthetischer Übungsartikel'}];
const services03=[{name:'Testnaht',sheet:'Pauschalen',value:0.25},{name:'Testband',sheet:'Zusätze',value:2}];
const versions03={fabric:'fabric-test03',foam:'foam-test03',work:'work-test03'};
const defaults03={variant_limit:3,fa:0,far:0,vlies_waste:0,pauschalen:[],fabrics,foam_articles:foams};
const categories03=['Polsterungen','Bodenbeläge','Vorhänge','Beschattungen'];
const uuid=()=>crypto.randomUUID();
const iso=()=>new Date().toISOString();
const blank=()=>({format:'freiraum-offline-03',version:3,customers:[],orders:[],trash:[],widths:[]});
let slot03='Erfassung';
const database03=new Promise((resolve,reject)=>{
  const req=indexedDB.open('Freiraum 03 '+new URL('./',location.href).pathname,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('records');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(Error('Lokaler Speicher nicht verfügbar.'));
});
async function transact(mutate){
  const db=await database03;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records',mutate?'readwrite':'readonly');
    const store=tx.objectStore('records'),key=slot03,request=store.get(key);
    let result,reason;
    request.onsuccess=()=>{
      const state=request.result||blank();
      try{
        result=mutate?mutate(state):state;
        if(mutate)store.put(state,key);
      }catch(e){reason=e;tx.abort();}
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(reason||Error('Lokale Speicheraktion fehlgeschlagen. Letzter vollständiger Stand erhalten.'));
  });
}
function must(ok,text){if(!ok)throw Error(text);}
const uuid03=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const validRev=r=>Number.isSafeInteger(r)&&r>=1;
function revision(old,raw){must((old?.revision||0)===(raw.revision||0),'Konflikt: Ein anderer Stand wurde gespeichert. Eingaben notieren und Angebot oder Kunde erneut öffnen.');}
function validTime(value){return typeof value==='string'&&Number.isFinite(Date.parse(value));}
function customerOK(c){
  must(c&&uuid03(c.id)&&validRev(c.revision)&&validTime(c.created)&&validTime(c.updated)&&['name','number','address','email','phone'].every(k=>typeof c[k]==='string')&&c.name.trim(),'Kundendaten unvollständig.');
}
function orderOK(o){
  must(o&&uuid03(o.id)&&validRev(o.revision)&&uuid03(o.customer_id)&&typeof o.title==='string'&&o.title.trim()&&['FA','FaR'].includes(o.billing)&&['open','completed'].includes(o.processing_status),'Kunde, Bezeichnung und gültige Angebotsdaten erforderlich.');
  must(validTime(o.created)&&validTime(o.updated)&&['quote_no','order_no','category','default_category','remark','customer_no'].every(k=>typeof o[k]==='string'),'Angebotskopf oder Speicherdatum ungültig.');
  if(o.previous_customers!==undefined){
    must(Array.isArray(o.previous_customers),'Historische Kundenstände ungültig.');
    o.previous_customers.forEach(customerOK);
  }
  customerOK(o.customer);must(o.customer_id===o.customer.id,'Historische Kundenzuordnung ungültig.');
  must(o.settings?.variant_limit===3&&o.catalog_versions&&Object.keys(versions03).every(k=>o.catalog_versions[k]===versions03[k]),'Unbekannter Testartikelstand.');
  must(Array.isArray(o.keep_fields)&&o.keep_fields.every(k=>typeof k==='string'&&/^[a-z_]+(?:\.[a-z_]+)?$/.test(k)&&!/(?:constructor|prototype|__proto__)/.test(k)),'Ungültige Übernahmefelder.');
  must(Array.isArray(o.items)&&Array.isArray(o.work_areas)&&o.work_areas.every(a=>uuid03(a.id)&&categories03.includes(a.category)&&typeof a.name==='string'),'Arbeitsbereich ungültig.');
  const areas=new Set(o.work_areas.map(a=>a.id)),ids=new Set();let seq=0,total=0;
  must(areas.size===o.work_areas.length,'Doppelter Arbeitsbereich.');
  for(const p of o.items){
    must(uuid03(p.id)&&!ids.has(p.id)&&Number.isSafeInteger(p.seq)&&p.seq>seq&&areas.has(p.area_id)&&typeof p.label==='string'&&typeof p.allow_rotation==='boolean','Position, Reihenfolge oder Bereich ungültig.');
    must(p.fabric&&typeof p.fabric.name==='string'&&typeof p.fabric.id==='string'&&typeof p.work==='string'&&typeof p.remark==='string','Material oder Positionsangabe ungültig.');
    if(p.fabric.mode==='provided')must(typeof p.fabric.provided_ref==='string'&&p.fabric.provided_ref.trim(),'Bezeichnung der bereitgestellten Bahn fehlt.');
    for(const [flag,keys] of [['nose',['nose_cm']],['backrest',['top_cm','bottom_cm']]])
      if(p[flag])must(keys.every(k=>/^\d{1,2}(?:[.,]\d{1,2})?$/.test(String(p[k]))),'Sonderform-Maße ungültig.');
    Freiraum.validate(p);ids.add(p.id);seq=p.seq;total+=Number(p.quantity);
    for(const k of ['length','width','quantity','plate_thickness','foam_height','allowance'])must(Number.isFinite(p[k]),'Ungültiges Positionsmaß.');
    if(p.position_services)must(p.position_services.version===versions03.work&&Array.isArray(p.position_services.indices)&&p.position_services.indices.every(i=>Number.isInteger(i)&&services03[i]),'Ungültige Positionsextras.');
  }
  must(total<=2000,'Höchstens 2.000 Teile pro Angebot.');
  for(const field of ['fabric_overrides','cut_choices'])must(o[field]&&typeof o[field]==='object'&&!Array.isArray(o[field]),'Zuschnittdaten fehlen.');
  for(const n of Object.values(o.fabric_overrides))must(Number.isFinite(n)&&n>=.001&&n<=1000,'Bestelllänge ungültig.');
  for(const v of Object.values(o.cut_choices))must(v&&['id','input_key','canonical'].every(k=>typeof v[k]==='string'),'Variantenwahl ungültig.');
}
function validateState(state){
  must(state?.format==='freiraum-offline-03'&&state.version===3&&['customers','orders','trash'].every(k=>Array.isArray(state[k])),'Unbekanntes Sicherungsformat.');
  must(Array.isArray(state.widths)&&state.widths.length<=1000&&state.widths.every(r=>fabrics.some(f=>f.id===r.id)&&Number.isFinite(r.width)&&r.width>=0.1&&r.width<=1000),'Teststoffbreiten ungültig.');
  const ids=new Set();
  for(const c of state.customers){customerOK(c);must(!ids.has(c.id),'Doppelte Kundenkennung.');ids.add(c.id);}
  for(const o of state.orders){orderOK(o);must(!ids.has(o.id)&&state.customers.some(c=>c.id===o.customer_id),'Ungültige Angebotszuordnung.');ids.add(o.id);}
  const gone=new Set();
  for(const r of state.trash){must(!gone.has(r.id)&&((r.kind==='order'&&state.orders.some(o=>o.id===r.id))||(r.kind==='customer'&&state.customers.some(c=>c.id===r.id))),'Papierkorb ungültig.');gone.add(r.id);}
}
async function localRequest(path,raw){
  if(path==='/api/catalog/'+versions03.fabric){
    const s=await transact();
    return [...fabrics,...s.widths.map(r=>customFabric(r.id,r.width))];
  }
  if(path.startsWith('/api/catalog/'))return ({[versions03.fabric]:fabrics,[versions03.foam]:foams,[versions03.work]:services03})[path.slice(13)]||[];
  if(path.startsWith('/api/fleece/'))return null;
  if(raw===undefined){
    const s=await transact();
    if(path.startsWith('/api/order/')){const o=s.orders.find(o=>o.id===path.slice(11));must(o,'Angebot fehlt.');return o;}
    must(path==='/api/bootstrap','Unbekannte Ansicht.');
    const trash=s.trash.map(r=>{
      const c=s.customers.find(c=>c.id===r.id),o=s.orders.find(o=>o.id===r.id);
      const references=c?s.orders.filter(o=>o.customer_id===c.id).map(o=>o.title):[];
      if(c&&s.orders.some(o=>o.customer_id===c.id||o.previous_customers?.some(h=>h.id===c.id)))references.push('Gespeicherte Angebotshistorie');
      return {...r,name:c?.name??o.title,linked:c?references:['Kunde · '+o.customer.name,...o.work_areas.map(a=>a.name),...o.items.map(p=>'Position '+p.seq)]};
    });
    return {customers:s.customers.slice().sort((a,b)=>a.name.localeCompare(b.name,'de')),orders:s.orders.map(o=>({...o,steps:o.items.length})).sort((a,b)=>b.updated.localeCompare(a.updated)),trash,settings:defaults03,categories:categories03,sources:{versions:versions03,folders:{},latest:{},log:[]},data_path:'Tablet · '+slot03};
  }
  return transact(s=>{
    if(path==='/api/recycle'){
      must(['order','customer'].includes(raw.kind)&&['remove','restore'].includes(raw.action),'Papierkorbaktionen prüfen.');
      must(s[raw.kind==='order'?'orders':'customers'].some(x=>x.id===raw.id),'Eintrag fehlt.');
      s.trash=s.trash.filter(x=>x.id!==raw.id);if(raw.action==='remove')s.trash.push({kind:raw.kind,id:raw.id});return {ok:true};
    }
    const gone=id=>s.trash.some(x=>x.id===id);
    if(['/api/customer','/api/customer/update'].includes(path)){
      const old=s.customers.find(c=>c.id===raw.id);
      if(path.endsWith('/update'))must(old&&!gone(old.id),'Kunde fehlt oder liegt im Papierkorb.');
      revision(old,raw);const c={...raw,id:old?.id||uuid(),revision:1+(old?.revision||0),created:old?.created||iso(),updated:iso()};
      customerOK(c);if(old)Object.assign(old,c);else s.customers.push(c);return c;
    }
    must(path==='/api/order','Aktion ist in 03 nicht verfügbar.');
    const old=s.orders.find(x=>x.id===raw.id),c=s.customers.find(x=>x.id===raw.customer_id);
    must(c&&!gone(raw.id)&&(!gone(c.id)||old?.customer_id===c.id),'Kunden auswählen oder Papierkorb prüfen.');
    revision(old,raw);
    if(old&&old.customer_id!==c.id)must(raw.confirm_customer===c.id,'Kundenwechsel bestätigen.');
    const historical=old?.customer_id===c.id?old.customer:c;
    const o={...structuredClone(raw),id:old?.id||uuid(),revision:1+(old?.revision||0),customer:structuredClone(historical),customer_no:historical.number,created:old?.created||iso(),updated:iso()};
    o.previous_customers=old?.previous_customers||[];
    if(old&&old.customer_id!==c.id)o.previous_customers=[...o.previous_customers,structuredClone(old.customer)];
    delete o.confirm_customer;orderOK(o);
    if(old)s.orders[s.orders.indexOf(old)]=o;else s.orders.push(o);return o;
  });
}