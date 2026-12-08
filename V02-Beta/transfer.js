'use strict';
function solve03(group){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('./worker.js');
    worker.onmessage=e=>{worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data.result);};
    worker.onerror=()=>{worker.terminate();reject(Error('Zuschnitt konnte nicht geprüft werden.'));};
    worker.postMessage({key:Freiraum.planKey(group),group});
  });
}
function sampleState(){
  const s=blank(),stamp=iso(),c={id:uuid(),created:stamp,updated:stamp,revision:1,name:'Musteratelier Farn',number:'TEST-01',address:'',phone:'',email:''};
  const o={id:uuid(),created:stamp,updated:stamp,revision:1,customer_id:c.id,customer:structuredClone(c),customer_no:c.number,title:'Musterbank im Wintergarten',quote_no:'TEST-01',order_no:'',category:'',default_category:'Polsterungen',processing_status:'open',billing:'FA',remark:'',settings:structuredClone(defaults03),catalog_versions:{...versions03},work_areas:[],items:[],cut_choices:{},fabric_overrides:{},keep_fields:['allow_rotation','area_id','fabric.width','fabric.available_length']};
  s.customers=[c];s.orders=[o];return s;
}
async function convert02(data){
  check02(data);
  const s=sampleState(),o=s.orders[0];
  const area={id:uuid(),name:'Polsterungen',category:'Polsterungen',subcategory:'Sitzplatte glatt'};
  o.category_area=area.id;o.work_areas.push(area);
  for(const p of data.positions){
    must(['plate','foam','extra','roll'].every(k=>p[k]!==null),'02-Aufmaß unvollständig. Zuschnittmaße in einer Testkopie ergänzen und erneut exportieren.');
    const f=dummyFabric('import-'+fabrics.find(x=>x.name===p.article).id+'-'+p.roll,p.article,p.roll);
    const baseId=fabrics.find(x=>x.name===p.article).id;
    if(!s.widths.some(r=>r.id===baseId&&r.width===p.roll))s.widths.push({id:baseId,width:p.roll});
    o.items.push({...defaultDraft(o),id:p.id,seq:p.seq,area_id:area.id,label:p.label,billing:o.billing,length:p.length,width:p.width,quantity:p.qty,allow_rotation:p.rotate,plate_thickness:p.plate,foam_height:p.foam,allowance:p.extra,
      fabric:{...snapshot(f),mode:'new',provided_ref:'',available_length:null}});
  }
  validateState(s);
  for(const g of Freiraum.groupFabrics(o.items)){
    const choice=data.plans[JSON.stringify([g.fabric.name,g.fabric.width])];
    if(!choice)continue;
    const search=await solve03(g),v=search.variants?.find(x=>x.id===choice.id);
    must(v&&Freiraum.quantities(g,v,choice.lfm).valid,'02-Zuschnittwahl oder Bestelllänge passt nicht zu den Positionen.');
    o.cut_choices[g.key]={id:v.id,canonical:v.canonical,input_key:Freiraum.planKey(g)};
    if(choice.lfm!==null)o.fabric_overrides[g.key]=choice.lfm;
  }
  return s;
}
async function checkSavedPlans(state){
  for(const o of state.orders){
    for(const g of Freiraum.groupFabrics(o.items,new Set([...Object.keys(o.cut_choices),...Object.keys(o.fabric_overrides)]))){
      const choice=o.cut_choices[g.key];
      // Windows retains obsolete choices as visibly stale when dimensions change.
      if(!choice||choice.input_key!==Freiraum.planKey(g))continue;
      const r=await solve03(g),v=r.variants?.find(v=>v.canonical===choice.canonical);
      must(v&&v.id===choice.id&&(g.fabric.mode==='provided'||Freiraum.quantities(g,v,o.fabric_overrides[g.key]).valid),'Zuschnittwahl oder Bestelllänge ist ungültig.');
    }
  }
}
function importJSON(text){
  return JSON.parse(text,(key,value)=>{
    must(!['__proto__','prototype','constructor'].includes(key),'Ungültiger Sicherungsschlüssel.');
    return value;
  });
}
async function installState(incoming){
  validateState(incoming);await checkSavedPlans(incoming);
  await transact(s=>{
    must(!s.customers.length&&!s.orders.length&&!s.trash.length&&!s.widths.length,'Konflikt: Zielbestand ist belegt. Zweiten leeren Bestand wählen.');
    Object.assign(s,incoming);
  });
  await refreshTransfer();
}
async function refreshTransfer(){
  bookCache.clear();fleeceCache.clear();planCache.clear();previewChoices.clear();
  await bootstrap();S.view='home';S.order=null;S.draft=null;S.edit=null;S.formDirty=false;S.orderDirty=false;render();
  $('where').textContent='Bestand · '+slot03+' · '+S.customers.length+' aktive Kunden · '+S.orders.length+' aktive Angebote';
}
async function openTransfer(){
  if(!['home','bin'].includes(S.view))return;
  $('where').textContent='Bestand · '+slot03;$('feedback').textContent='';$('transfer').showModal();
}
async function transferAction(fn){
  if(S.busy)return;S.busy=true;$('transfer').inert=true;
  try{await fn();}catch(e){$('feedback').textContent=e.message||'Sicherungsdatei konnte nicht verarbeitet werden.';}
  finally{S.busy=false;$('transfer').inert=false;}
}
$('switchSlot').onclick=()=>transferAction(async()=>{
  slot03=slot03==='Erfassung'?'Rücksicherung':'Erfassung';await refreshTransfer();$('feedback').textContent='Testbestand gewechselt.';
});
$('seed').onclick=()=>transferAction(async()=>{await installState(sampleState());$('feedback').textContent='Musterangebot angelegt.';});
$('addWidth').onclick=()=>transferAction(async()=>{
  const text=$('testWidth').value.trim().replace(',','.');
  const width=Number(text),id=fabrics.find(f=>f.name===$('testFabric').value).id;
  must(/^\d+(?:\.\d{1,2})?$/.test(text)&&width>=0.1&&width<=1000,'Gültige Breite von 0,1 bis 1.000 cm eingeben.');
  await transact(s=>{
    if(!s.widths.some(r=>r.id===id&&r.width===width))s.widths.push({id,width});
    validateState(s);
  });
  await refreshTransfer();$('feedback').textContent='Testbahn im Stoffkatalog verfügbar.';
});
$('exportFile').onclick=()=>transferAction(async()=>{
  const data=await transact();validateState(data);
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='Freiraum-03-'+slot03+'-'+iso().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);$('feedback').textContent='Sicherung in Dateien ablegen.';
});
$('importFile').onchange=()=>transferAction(async()=>{
  const f=$('importFile').files[0];$('importFile').value='';if(!f)return;
  const target=await transact();must(!target.customers.length&&!target.orders.length&&!target.widths.length,'Konflikt: Zielbestand belegt.');
  must(f.size<=64000000,'Sicherung zu groß (maximal 64 MB).');
  let data=importJSON(await f.text());if(data?.format==='freiraum-offline-02')data=await convert02(data);
  await installState(data);$('feedback').textContent='Testbestand vollständig eingelesen.';
});
$('closeTransfer').onclick=()=>$('transfer').close();
async function offlineCheck(){
  $('ready').textContent='Offline-Prüfung läuft';
  try{
    await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;
    must(navigator.serviceWorker.controller,'Startseite erneut öffnen.');
    const channel=new MessageChannel();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{channel.port1.close();reject(Error());},12000);
      channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();e.data==='ready-03'?resolve():reject(Error());};
      navigator.serviceWorker.controller.postMessage('check-03',[channel.port2]);
    });
    await transact();$('ready').textContent='Offline bereit';
  }catch{$('ready').textContent='Offline-Prüfung offen · online erneut öffnen';}
}
navigator.serviceWorker?.addEventListener('controllerchange',offlineCheck);
