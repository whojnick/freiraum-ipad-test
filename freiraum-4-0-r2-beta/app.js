'use strict';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = value => structuredClone(value);
const fmt = (value,digits=2) => value===null || value===undefined ? 'offen' : Number(value).toLocaleString('de-AT',{maximumFractionDigits:digits});
const date = value => value ? new Date(value).toLocaleString('de-AT',{timeZone:'Europe/Vienna'}) : '';
const S = {view:'home',order:null,defaults:null,customers:[],orders:[],categories:[],draft:null,formDirty:false,orderDirty:false,busy:false,page:0,edit:null};
let toastTimer;
function toast(message,error=false) { $('toast').textContent=message; $('toast').hidden=false; $('toast').style.background=error?'#823b2e':'#203b48'; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,error?12000:5000); }
const api=localRequest;
async function run(fn) { await discountWrite; if(S.busy)return; S.busy=true; try{await fn();}catch(e){if(e instanceof StillEditing)return;markProblems();toast(e.message,true);const error=$('formerror');if(error){error.textContent=e.message;error.hidden=false;}}finally{S.busy=false;} }
async function bootstrap() { const b=await api('/api/bootstrap'); S.sources=b.sources;await loadBooks(b.sources.versions,b.books);S.defaults=b.settings;S.trash=b.trash;const gone=new Set(b.trash.map(r=>r.id));S.customers=b.customers.filter(c=>!gone.has(c.id));S.orders=b.orders.filter(o=>!gone.has(o.id));S.categories=b.categories;S.dataPath=b.data_path; }
function field(label,key,value,{keep=false,type='text',options=null,span='',hint=''}={}) {
  const id='p_'+key.replaceAll('.','_');
  const keeper=keep?`<label class="keep" title="${esc(label)} für die nächste Position behalten"><input type="checkbox" data-keep="${esc(key)}" aria-label="${esc(label)}: Wert behalten" ${S.order.keep_fields.includes(key)?'checked':''}><span>${key.startsWith('nose_')?'Wert behalten':'Behalten'}</span></label>`:'';
  const control=options?`<select id="${id}" data-p="${esc(key)}">${options.map(o=>`<option value="${esc(o[0])}" ${key==='foam_kind'&&!o[0]?'disabled':''} ${String(value)===String(o[0])?'selected':''}>${esc(o[1])}</option>`).join('')}</select>`:type==='checkbox'?`<input type="checkbox" id="${id}" data-p="${esc(key)}" ${value?'checked':''}>`:`<input id="${id}" data-p="${esc(key)}" ${key==='fabric.available_length'?'data-original-cm="'+esc(S.draft.fabric.available_length??'')+'"':''} value="${esc(value)}" ${type==='decimal'?'inputmode="decimal"':type==='integer'?'inputmode="numeric"':''} autocomplete="off">`;
  if(['length','width','quantity','plate_thickness','allowance','nose_length_cm','nose_width_cm','nose_length2_cm','nose_width2_cm','top_cm','bottom_cm'].includes(key))
    return `<div class="field compact-num ${span}"><label for="${id}">${esc(label)}</label>${control}${keeper}</div>`;
  return `<div class="field ${span} ${type==='checkbox'?'booleanfield':''}"><div class="fieldcaption"><label for="${id}" ${type==='checkbox'?'class="checkline"':''}>${type==='checkbox'?control:''}${esc(label)}</label>${keeper}</div>${type==='checkbox'?'':control}${hint?`<div class="fieldhint">${esc(hint)}</div>`:''}</div>`;
}
function get(obj,key){return key.split('.').reduce((v,k)=>v?.[k],obj);}
function set(obj,key,val){const parts=key.split('.');const last=parts.pop();let o=obj;for(const part of parts)o=o[part];o[last]=val;}
// Snapshot from Quelle_Art_Ausführung.xlsx. Explicit imports supersede this
// baseline for new orders. Never apply field cleanup when opening an old item.
const baselineMatrix=Object.freeze({
  "Sitz": "ABCDEGHIJ",
  "Lehne": "ABCDEGHIJ",
  "Sessel sitz": "ABCDEIJ",
  "Liegefläche": "ABCDEGIJ",
  "Hochlehne": "ABCGHIJ",
  "Rückwand": "ABCGHIJ",
  "lose Polster": "ABCDEHJ",
  "Bettrückwand": "ABCGHIJ",
  "Sessel Lehne": "AFGIJ",
  "Kissen": "K",
  "Fensterliege": "ABCDEGIJ"
});
const artName=raw=>({
  'sessel sitz':'Sesselsitz','sessel lehne':'Sessellehne'
})[raw.toLowerCase()]??Object.keys(baselineMatrix).find(k=>k.toLowerCase()===raw.toLowerCase())??raw;
const matrixNames=Object.keys(baselineMatrix).map(artName);
const establishedArts=['Sitz','Lehne','Sesselsitz','Liegefläche','Hochlehne','Rückwand','Bettrückwand','Sessellehne'];
function matrixCode(name,records){
  const key=Object.keys(baselineMatrix).find(k=>artName(k)===name);
  if(!records)return baselineMatrix[key]||'';
  return Object.keys(records.find(r=>artName(r.name)===name)?.marks||{}).sort().join('');
}
function executions(code){
  return Object.keys(Freiraum.labels).filter(execution=>code.includes(Freiraum.letter({execution}))&&
    (execution==='K'?code.includes('K'):code.includes('J')&&!code.includes('K')));
}
function artRules(name,order=S.order){
  const code=matrixCode(name,bookCache.get(order?.catalog_versions?.matrix));
  return {code,choices:executions(code),nose:code.includes('G'),form:code.includes('H')};
}
function allowedArts(){return matrixNames.filter(name=>artRules(name).choices.length);}
function executionLabel(p){return Freiraum.labels[p.execution]||p.execution||'';}
function executionOptions(p){
  if(!p.r1)return [[p.execution||'',p.execution||'Altposition · offen']];
  return artRules(p.work).choices.map(k=>[k,Freiraum.labels[k]]);
}
function artOptions(p){
  const list=allowedArts();
  if(p.work&&!list.includes(p.work))list.unshift(p.work);
  return list.map(name=>[name,name]);
}
function changeArt(p,carry=false){
  if(!p.r1)return;
  const r=artRules(p.work),remove=[];
  p.rules=r.code;
  if(!r.choices.includes(p.execution)){
    p.execution=r.choices[0]||'';
    if(!carry)S.order.keep_fields=S.order.keep_fields.filter(k=>k!=='execution');
  }
  if(!r.nose||Freiraum.zipped(p)){
    noseExpansion.delete(p);
    remove.push('nose','nose_length','nose_width','nose_length_cm','nose_width_cm','nose_length2_cm','nose_width2_cm');
  }
  if(!r.form||p.execution==='K'){
    if(p.backrest)p.foam_height='';
    remove.push('backrest','top_cm','bottom_cm');
    delete p.backrest;
  }
  if(!Freiraum.hasPlate(p))remove.push('plate_thickness','plate_mode','plate_manual');
  if(p.execution==='K')remove.push('foam_height','foam_kind','foam_article','foam_mode','foam_manual');
  if(!Freiraum.zipped(p))remove.push('zip_side','zip_mm');
  if(Freiraum.fixed(p)&&!carry)S.order.keep_fields=S.order.keep_fields.filter(k=>k!=='allow_rotation');
  if(p.execution==='B'){
    remove.push('nose_width','nose_width_cm','nose_width2_cm','nose_length2_cm');
    if(p.nose&&!p.nose_length)remove.push('nose');
    noseExpansion.delete(p);
  }
  if(Freiraum.cloth(p)==='C')remove.push('nose_width2_cm');
  if(Freiraum.cloth(p)==='D')remove.push('nose_length2_cm');
  if(Freiraum.freeEdge(p))remove.push('allowance');
  if(!carry&&remove.some(k=>k.startsWith('nose_')&&k.endsWith('_cm')&&p[k]))
    toast('Unzulässige Polsternasen wurden für diese Ausführung geleert.');
  for(const key of remove)delete p[key];
  if(!Freiraum.hasPlate(p))Object.assign(p,{plate_thickness:0,plate_mode:'existing',plate_manual:null});
  else if(!carry&&!$('p_plate_thickness'))Object.assign(p,{plate_thickness:'',plate_mode:'new'});
  if(p.execution==='K')Object.assign(p,{foam_height:0,foam_mode:'existing',foam_article:'',foam_kind:'',foam_manual:null});
  else if(!carry&&!$('p_foam_mode'))Object.assign(p,{foam_height:'',foam_mode:'new',foam_kind:'Normal'});
  if(Freiraum.freeEdge(p))p.allowance=0;
  else if(p.allowance===0)p.allowance='';
  if(!carry&&S.order.keep_fields.some(k=>remove.includes(k))){
    S.order.keep_fields=S.order.keep_fields.filter(k=>!remove.includes(k));
    S.orderDirty=true;
  }
}
function defaultDraft(){const p={r1:!!S.order.section2,rules:artRules(allowedArts()[0]).code,area_id:S.order.default_category==='Polsterungen'||!S.order.default_category?'@polster':'',work:allowedArts()[0]||'',execution:'glatt',billing:S.order.billing,label:'',remark:'',length:'',width:'',quantity:1,plate_thickness:1,plate_mode:'new',foam_mode:'new',foam_height:'',foam_kind:'Normal',foam_article:'',allowance:'',allow_rotation:true,labor_hours:'',foam_manual:'',plate_manual:'',fabric:{...snapshot(emptyFabric()),mode:'new',provided_ref:'',available_length:''}};changeArt(p,true);return p;}

function carriedDraft(p){if(!p)return defaultDraft();const next=defaultDraft();if(p.fabric.mode==='provided'&&S.order.keep_fields.includes('fabric.mode')&&S.order.keep_fields.includes('fabric.provided_ref')){next.fabric=clone(p.fabric);next.fabric.roll_id=p.fabric.roll_id||p.fabric.id;}if(p.fabric.mode==='provided')next.provided_defaults={width:p.fabric.width,available_length:p.fabric.available_length};for(const key of S.order.keep_fields){if(key==='billing'||(p.fabric.mode!=='provided'&&['fabric.width','fabric.available_length'].includes(key)))continue;if(key==='fabric.id'){if(p.fabric.mode==='new')next.fabric={...snapshot(articleList('fabric').find(f=>f.id===p.fabric.id)||p.fabric),mode:'new',provided_ref:'',available_length:''};}else if(key==='fabric.mode'){next.fabric.mode=p.fabric.mode;if(p.fabric.mode==='provided'){if(!next.fabric.roll_id){next.fabric.id='provided:';next.fabric.name='Bereitgestellter Stoff';}}}else if(get(p,key)!==undefined)set(next,key,clone(get(p,key)));}if(next.fabric.mode==='provided'&&!next.fabric.roll_id){Object.assign(next.fabric,{pattern_status:'unknown',patterned:false,rapport_kett:0,rapport_schuss:0,source:'',provided_ref:next.fabric.provided_ref||''});}if(next.fabric.mode==='new'){const article=articleList('fabric').find(f=>f.id===next.fabric.id);if(article){next.fabric.width=article.width;next.fabric.price_lfm=article.price_lfm;}next.fabric.available_length=null;}if(S.order.keep_fields.includes('allow_rotation')&&p.rotation_manual)next.rotation_manual=true;
  for(const k of ['nose_length','nose_width'])if((S.order.keep_fields.includes(k+'_cm')||S.order.keep_fields.includes(k+'2_cm'))&&p.nose&&p[k])next.nose=next[k]=true;
  if(p.backrest&&['top_cm','bottom_cm'].some(k=>S.order.keep_fields.includes(k)))next.backrest=true;
  if(!allowedArts().includes(next.work))next.work=allowedArts()[0]||'';
  changeArt(next,true);
  rotationDefault(next);return next;}
function context(){const o=S.order;return `<div class="context"><span>Kunde: <strong>${esc(o.customer?.name||S.customers.find(c=>c.id===o.customer_id)?.name||'noch auswählen')}</strong></span><span>Angebot: <strong>${esc(o.title||'noch benennen')}</strong></span><span>Bearbeitung ${processingLabel(o)}</span><span>${esc(o.billing)} · ${esc(o.quote_no||'ohne Angebotsnummer')}</span></div>`;}

function footerText(){return `Arbeitsstand 4.0 r2 Beta · Nur Testdaten verwenden · Lokale Speicherung: ${S.dataPath||''}${S.order?.id?' · Gespeicherter Stand '+S.order.revision+' · '+date(S.order.updated):''}`;}
function render() {
  if(S.view==='rooms'&&!$('maincontent').classList.contains('roomsview'))Rooms.resetView();
  if($('maincontent').classList.contains('calcview')){
    rememberCalculation();
  }
  const views=[['order',S.view==='order'?'Angebot':'Angebot'],['measure',S.view==='order'?'Aufmaß →':'Aufmaß'],['summary','Zusammenfassung'],['cut','Zuschnitte'],['calc','Kalkulation']];
  if(S.view==='rooms'||(S.view==='order'&&S.order?.default_category==='Bodenbelag'))views.splice(1,4,['rooms','Raummaß']);
  $('nav').innerHTML=['home','bin'].includes(S.view)?'':views.map(([id,label])=>`<button type="button" data-action="nav" data-view="${id}" class="${S.view===id||(S.view==='plates'&&id==='cut')?'active':''}" ${!S.order.id&&id!=='order'?'disabled':''}>${label}</button>`).join('');
  $('maincontent').innerHTML=({bin:binView,home:homeView,order:orderView,measure:measureView,rooms:Rooms.view,summary:summaryView,calc:calcView,cut:cutView,plates:platesView}[S.view])();
  if(S.view==='rooms')Rooms.update();
  $('footer').textContent=footerText();
  $('maincontent').className=S.view+'view';if(S.view==='calc')restoreCalculation();const head=$('headcontext');if(head)head.textContent=S.order?((S.order.customer?.name||S.customers.find(c=>c.id===S.order.customer_id)?.name||'Kunde wählen')+' · '+(S.order.title||'Neues Angebot')):'';if(S.view==='measure'){ updateVisibility(); updatePreview();updatePositionControls(); }
}
function clientRows(){
 const q=(S.clientQuery||'').toLocaleLowerCase('de');
 return S.customers.filter(c=>[c.name,c.number].join(' ').toLocaleLowerCase('de').includes(q)).map(c=>`<p><a href="#kunde" data-action="client-link" data-id="${esc(c.id)}">${esc(c.name)}</a> ${binButton('customer',c.id,c.name)}</p>`).join('')||'<p>Keine passenden Kunden.</p>';
}
function legacyOptions(current,old){
 return [[current,current],...(old&&old!==current?[[old,old+' · Altstand']]:[])];
}
function presence(label,key,mode){
 const id='p_'+key.replaceAll('.','_');
 return `<div><strong>${esc(label)}</strong><label class="rowcheck" for="${id}"><input id="${id}" aria-label="${esc(label)}" data-p="${key}" data-present="${mode}" type="checkbox" ${get(S.draft,key)===mode?'checked':''}> Ja</label><label class="keep"><input type="checkbox" data-keep="${key}" aria-label="${esc(label)} behalten" ${S.order.keep_fields.includes(key)?'checked':''}>Behalten</label></div>`;
}
// The decision belongs to this draft only. Never copy it into a saved item or a new draft.
const rotationIntents=new WeakMap();
function rotationPeers(p,order,editing){
 const f=p.fabric;
 if(!Freiraum.patterned(f)||Freiraum.needsFabric(p))return [];
 const supplied=f.mode==='provided';
 if(supplied&&(!f.roll_id||f.roll_id.startsWith('provided:')))return [];
 return order.items.filter(other=>{
   const b=other.fabric;
   if(Freiraum.fixed(other)||other.id===editing||b.mode!==f.mode||!Freiraum.patterned(b))return false;
   if(supplied)return b.roll_id===f.roll_id;
   return Freiraum.fabricKey(b)===Freiraum.fabricKey(f);
 });
}
function askRotation(draft){
 const peers=rotationPeers(draft,S.order,S.edit);
 rotationIntents.delete(draft);
 if(!peers.length)return;
 const dlg=document.createElement('dialog');
 dlg.id='rotationQuestion';
 dlg.setAttribute('aria-labelledby','rotationTitle');
 dlg.innerHTML=`<form method="dialog"><div class="dialoghead"><h2 id="rotationTitle">90°-Drehung ${draft.allow_rotation?'erlauben':'sperren'}?</h2></div>
 <div class="dialogbody"><strong>${esc(draft.fabric.name)}</strong>
 <p>Auch für Position ${peers.map(p=>p.seq).join(', ')} in diesem Angebot übernehmen?</p>
 <p>Die Freigabe erlaubt eine gemeinsame Drehung. Die Variante bestimmt die tatsächliche Lage. Ohne gemeinsame Freigabe bleiben alle Teile ungedreht.</p></div>
 <div class="dialogfooter"><button value="no" autofocus>Nein, nur diese Position</button><button class="primary" value="yes">Ja, für alle</button></div></form>`;
 document.body.append(dlg);
 dlg.onclose=()=>{
   if(dlg.returnValue==='yes')rotationIntents.set(draft,{ids:peers.map(p=>p.id),allow:draft.allow_rotation});
   dlg.remove();
 };
 dlg.showModal();
}
function rotationDefault(p){
 if(!p.rotation_manual)p.allow_rotation=!(Freiraum.patterned(p.fabric)||p.fabric.pattern_status==='pattern');
}
function snapshot(article){
 const repeat=k=>{
    const value=article['raw_'+k]??article['rapport_'+k]??0;
    const n=String(value).trim()===''?0:sourceNumber(value);
    must(Number.isFinite(n)&&n>=0&&n<=10000,'Rapport der Stoffquelle prüfen.');
    return n;
  };
 const kett=repeat('kett'),schuss=repeat('schuss'),patterned=kett>0||schuss>0;
 return {...clone(article),source_kett:kett,source_schuss:schuss,rapport_kett:kett,rapport_schuss:schuss,patterned,
   pattern_status:patterned?'pattern':article.id?'plain':'unknown'};
}
function weaveInfo(f){
  return ['kett','schuss'].map(key=>{
    const value=f['raw_'+key]??f['source_'+key];
    if(value==null||!String(value).trim()||Freiraum.n(value)===0)return '';
    return `<span>${key==='kett'?'Kett':'Schuss'} <b>${esc(value)}</b></span>`;
  }).join('');
}
function fabricFields(p){
  const f=p.fabric;
  const allowance=Freiraum.freeEdge(p)?'':field('Zugabe (cm) *','allowance',p.allowance,{keep:true,type:'decimal'});
  const rotation=Freiraum.fixed(p)?'':field('90° drehen erlaubt','allow_rotation',p.allow_rotation,{keep:true,type:'checkbox',span:'rotation'});
  const settings=`<div class="material-settings full">${allowance}${rotation}</div>`;
  if(f.mode!=='provided'){
    return `${settings}<div class="weave-info full">${weaveInfo(f)}</div>${catalogDisplay(p)}`;
  }
  const length=f.available_length==null||f.available_length===''?'':Number((f.available_length/100).toPrecision(15));
  const status=statusOf(f);
  const options=[['plain','Ohne Muster'],['pattern','Mit Muster']];
  if(status==='unknown')options.unshift(['unknown','Bitte wählen']);
  return `${suppliedPicker(p)}
    ${field('Stoffbezeichnung *','fabric.provided_ref',f.provided_ref,{keep:true})}
    <div class="fabric-measures full">
      ${field('Stofflänge (lfm) *','fabric.available_length',length,{keep:true,type:'decimal'})}
      ${field('Stoffbreite (cm) *','fabric.width',f.width,{keep:true,type:'decimal'})}
    </div>
    <div class="fabric-measures full">
      ${field('Musterstatus','fabric.pattern_status',status,{options})}
      ${status==='pattern'?field('Kett (cm)','fabric.rapport_kett',f.rapport_kett,{type:'decimal'})+
        field('Schuss (cm)','fabric.rapport_schuss',f.rapport_schuss,{type:'decimal'}):''}
    </div>${settings}`;
}
function statusOf(f){if(Freiraum.patterned(f))return 'pattern';return f.pattern_status||(f.patterned||+f.source_kett||+f.source_schuss||+f.rapport_kett||+f.rapport_schuss?'pattern':'plain');}
function materialSearch(kind, label) {
 const id = `${kind}Search`;
 return `<div class="material-search"><label for="${id}">${label}</label>
   <input id="${id}" type="search" data-search="${kind}" role="combobox" aria-expanded="false"
          aria-autocomplete="list" aria-controls="${id}Hits" autocomplete="off">
   <div id="${id}Hits" class="material-hits" role="listbox" aria-label="${label}" hidden></div></div>`;
}

function closeHits(input) {
 const list = $(input.getAttribute('aria-controls'));
 list.hidden = true;
 input.setAttribute('aria-expanded','false');
 input.removeAttribute('aria-activedescendant');
}

function showHits(input) {
 const kind = input.dataset.search;
 const words = input.value.toLocaleLowerCase('de').trim().split(/\s+/);
 if (!words[0]) { closeHits(input); return; }
 const hits = articleList(kind).filter(a => words.every(word => a.name.toLocaleLowerCase('de').includes(word)));
 const list = $(input.getAttribute('aria-controls'));
 list.innerHTML = hits.map((a,i) => `<div id="${input.id}Hit${i}" role="option" aria-selected="false"
   data-hit="${esc(a.id)}">${esc(a.name)}</div>`).join('') || '<div role="option" aria-disabled="true">Keine Treffer</div>';
 list.hidden = false;
 list.scrollTop = 0;
 input.setAttribute('aria-expanded','true');
 input.removeAttribute('aria-activedescendant');
}

function acceptHit(input, hit) {
 const id = input.dataset.search === 'foam' ? 'p_foam_article' : 'p_fabric_id';
 const select = $(id);
 select.value = hit.dataset.hit;
 input.value = hit.textContent;
 closeHits(input);
 select.dispatchEvent(new Event('change',{bubbles:true}));
 $(id).focus();
}

document.addEventListener('input', e => { if (e.target.dataset.search) showHits(e.target); });
document.addEventListener('pointerdown', e => {
 for (const input of document.querySelectorAll('[data-search][aria-expanded="true"]')) {
   if (!input.parentElement.contains(e.target)) closeHits(input);
 }
 if (e.pointerType === 'mouse' && e.target.closest('[data-hit]')) e.preventDefault();
});
document.addEventListener('click', e => {
 const hit = e.target.closest('[data-hit]');
 if (hit) acceptHit(hit.closest('.material-search').querySelector('input'), hit);
});
document.addEventListener('keydown', e => {
 const input = e.target;
 if (!input.dataset.search) return;
 if (e.key === 'Escape' || e.key === 'Tab') { closeHits(input); return; }
 const list = $(input.getAttribute('aria-controls'));
 if (!['ArrowDown','ArrowUp','Enter'].includes(e.key)) return;
 if (list.hidden && e.key !== 'Enter') showHits(input);
 if (list.hidden) return;
 const options = Array.from(list.querySelectorAll('[data-hit]'));
 if (!options.length) return;
 const current = options.findIndex(o => o.getAttribute('aria-selected') === 'true');
 e.preventDefault();
 if (e.key === 'Enter') { acceptHit(input, options[Math.max(0,current)]); return; }
 const index = e.key === 'ArrowDown' ? Math.min(options.length-1,current+1) : current < 0 ? options.length-1 : Math.max(0,current-1);
 if (current >= 0) options[current].setAttribute('aria-selected','false');
 options[index].setAttribute('aria-selected','true');
 input.setAttribute('aria-activedescendant', options[index].id);
 options[index].scrollIntoView({block:'nearest'});
});
const bookCache=new Map(), fleeceCache=new Map();
async function loadBooks(versions={},books=null) {
 for(const id of Object.values(versions||{})){
   if(!id)continue;
   if(books?.[id]){
      bookCache.set(id,selectableRecords(books[id]));
      if(id.startsWith('foam-'))fleeceCache.set(id,books[id].fleece??null);
      continue;
    }
    if(!bookCache.has(id))bookCache.set(id,await api('/api/catalog/'+id));
   if(id.startsWith('foam-')&&!fleeceCache.has(id))fleeceCache.set(id,await api('/api/fleece/'+id));
 }
}
function articleList(kind){
 if(!S.order?.catalog_versions)return kind==='fabric'?S.order.settings.fabrics:S.order.settings.foam_articles;
 return bookCache.get(S.order.catalog_versions[kind])||[];
}
function emptyFabric(){
 return {id:'',name:'Bitte Stoff auswählen',width:'',source:'',pattern_status:'unknown',patterned:false,price_lfm:null,rapport_kett:0,rapport_schuss:0};
}
function importHistory() {
 return S.sources.log.map(x=>`<p>${esc(date(x.stamp))} · ${esc(SOURCE_NAMES[x.kind])} · ${esc(x.result)}</p>`).join('');
}
function importBox() {return sourceControls();}
const SOURCE_NAMES = {fabric:'Quelle_Stoffe.xlsx',foam:'Quelle_Schaum.xlsx',work:'Quelle_Arbeit.xlsx',matrix:'Quelle_Art_Ausführung.xlsx'};
function stockName(f){return [f.supplier,f.collection,f.cloth,f.color].filter(Boolean).join(' · ')||f.name;}
function amountInput(g,i){
 const stock=g.fabric.mode==='provided';
 const value=stock?g.fabric.available_length/100:(S.order.fabric_overrides[g.key]??(g.chosen?g.chosen.length/100:''));
 return `<label>${stock?'Verfügbarer Vorrat (lfm)':'lfm Bestellung'}<input data-override="${i}" id="manual_${i}" value="${esc(value)}" inputmode="decimal"></label><button data-action="amount" data-index="${i}">${stock?'Vorrat speichern':'Bestellung bestätigen'}</button>`;
}
function extraRows(order) {
 const records = bookCache.get(order.catalog_versions?.work);
 return records ? records.filter(r=>r.sheet==='Pauschalen'||r.sheet==='Zusätze') : order.settings.pauschalen;
}
const square=value=>value==null?'offen':value.toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2});

function homeView(){
  const list=S.orders.filter(o=>!S.offerFilter||S.offerFilter==='all'||o.processing_status===S.offerFilter).filter(o=>!S.offerQuery||[o.customer.name,o.title,o.quote_no,processingLabel(o)].join(' ').toLocaleLowerCase('de').includes(S.offerQuery));
  return `<div class="titleline"><div><h1>Angebote</h1><div class="muted">Kunden wählen und Angebote bearbeiten.</div></div><div class="actions"><button data-action="import-job">Auftrag einlesen</button><button data-action="customer">Neuer Kunde</button><button data-action="customer-edit" ${!S.customers.length?'disabled':''}>Kunde bearbeiten</button></div></div><div class="notice info">4.0 r2 Beta · Polsterungen und Raumaufmaß für Bodenbelag. Für die Weitergabe das gespeicherte Angebot öffnen.</div><label for="clients">Kunden suchen<input id="clients" type="search" value="${esc(S.clientQuery||'')}"></label><details class="clientlist"><summary>Kundenliste</summary><div id="clientRows">${clientRows()}</div></details><section class="panel"><div class="panelhead"><h2>Gespeicherte Angebote</h2><span>${list.length} von ${S.orders.length}</span></div><div class="panelbody grid two"><label for="offerSearch">Kunde / Angebot suchen<input type="search" id="offerSearch" value="${esc(S.offerQuery||'')}" autocomplete="off"></label><label for="offerFilter">Bearbeitung<select id="offerFilter"><option value="all">Alle Angebote</option>${Object.entries(processingLabels).map(([key,label])=>`<option value="${key}" ${S.offerFilter===key?'selected':''}>${label}</option>`).join('')}</select></label></div><div id="offerRows">${offerRows(list)}</div></section><div class="sectionactions"><button data-action="bin">Papierkorb</button><button data-action="demo">Testfall 2,88 / 3,00 lfm anlegen</button><button data-action="demo180">Testfall 180 cm / 2,80 lfm anlegen</button><button class="primary" style="margin-left:auto" data-action="new">Neues Angebot →</button></div>`;
}

function headerField(label,key,options=null,span=''){
  const id='h_'+key,o=S.order;
  const input=options?`<select id="${id}" data-header="${key}">${options.map(([v,t])=>`<option value="${esc(v)}" ${o[key]===v?'selected':''}>${esc(t)}</option>`).join('')}</select>`:key==='remark'?`<textarea id="${id}" data-header="${key}">${esc(o[key])}</textarea>`:`<input id="${id}" data-header="${key}" value="${esc(o[key])}">`;
  if(['length','width','quantity','plate_thickness','allowance','nose_length_cm','nose_width_cm','top_cm','bottom_cm'].includes(key))
    return `<div class="field compact-num ${span}"><label for="${id}">${esc(label)}</label>${control}${keeper}</div>`;
  return `<div class="field ${span}"><div class="fieldcaption"><label for="${id}">${esc(label)}</label></div>${input}</div>`;
}
function orderView(){
  const o=S.order,current=S.customers.find(c=>c.id===o.customer_id);
  const customer=o.id&&o.customer?.id===o.customer_id?o.customer:current;

  return `<div class="titleline"><div><h1>${o.id?'Angebot bearbeiten':'Neues Angebot anlegen'}</h1><div class="muted">Kunde auswählen, Projekt erfassen und zum Aufmaß wechseln.</div></div>
  ${o.id?'<button data-action="delivery">Übergabe &amp; Ausgabe</button>':''}
  ${o.id&&!desktop?'<button data-action="photos">Fotos</button>':''}</div>
  <div class="order-columns"><section class="panel"><div class="panelhead"><h2>Kunde</h2></div><div class="panelbody">
${o.id?'<button data-action="change-customer">Kunde ändern</button>':`  <div class="customersearch"><label for="customerSearch">Kunden suchen</label><input id="customerSearch" type="search" placeholder="Nach Namen filtern" autocomplete="off"></div>
  ${headerField('Kunde *','customer_id',[['','Bitte auswählen'],...S.customers.map(c=>[c.id,c.name])])}
`}
  <dl class="customerdata"><dt>Name</dt><dd>${esc(customer?.name||'—')}</dd><dt>Kundennummer</dt><dd>${esc(customer?.number||"—")}</dd>${o.id && (o.customer_no||"")!==(customer?.number||"")?`<dt>Abweichender Angebotsaltstand</dt><dd>${esc(o.customer_no||"leer")} · Zuordnung offen</dd>`:""}<dt>Adresse</dt><dd>${esc(customer?.address||'—')}</dd><dt>Telefon</dt><dd>${esc(customer?.phone||'—')}</dd><dt>E-Mail</dt><dd>${esc(customer?.email||'—')}</dd></dl>
  <div class="customerbuttons"><button data-action="customer">+ Neuer Kunde</button><button data-action="customer-edit" ${!S.customers.length?'disabled':''}>Kunde bearbeiten</button></div>
  <p class="smalltext muted">${o.id?'Gespeicherte Kundendaten dieses Angebots.':'Die Kundendaten werden beim Anlegen in das Angebot kopiert.'}</p>

  ${o.order_no?`<p class="smalltext muted">Referenz aus dem Altbestand · bisherige Auftragsnummer: ${esc(o.order_no)}</p>`:''}
</div></section><section class="panel"><div class="panelhead"><h2>Angebot</h2></div><div class="panelbody"><div class="grid three">
  <div class="offer-status full">${headerField('Status','processing_status',Object.entries(processingLabels))}${headerField('Angebotsnummer','quote_no')}</div>
  ${headerField('Projektbezeichnung *','title',null,'span2')}${headerField('Abrechnung · Vorgabe','billing',[['FA','Facharbeiter (FA)'],['FaR','Facharbeiter Regie (FaR)']])}</div>
  ${headerField('Bemerkungen','remark',null,'full')}
  <div id="formerror" class="notice error" hidden></div></div></section></div>
  ${offerSections(o)}<p class="required-note">* Pflichtfeld</p><div class="actionbar orderbar"><button data-action="back-offers">← Angebote</button><div class="actions"><button data-action="discard-header">Verwerfen</button><button class="quiet" data-action="save">Speichern</button></div><span></span></div>`;
}
function offerSections(o){
 const section=(title,kind,add,entry,links)=>`<section class="offer-section">
   <div><button class="section-toggle" data-action="fold-section" aria-expanded="false" aria-controls="links-${kind}">${title}</button>
   <button class="section-enter" data-action="enter-${kind}">${entry} →</button><button data-action="add-${kind}">+ ${add}</button></div>
   <div hidden id="links-${kind}">${links.join('')}</div></section>`;
 const number=i=>String(i).padStart(2,'0')+' ';
 return `<section class="panel offer-sections"><div class="panelhead"><h2>Bereiche im Angebot</h2>
 </div>

   ${section('Polsterungen','position','Position','Aufmaß',o.items.map(p=>posLink(p,number(p.seq)+[p.work,p.label].filter(Boolean).join(' · '))))}
   ${section('Bodenbeläge','room','Raum','Raumaufmaß',(o.rooms||[]).map((r,i)=>`<a href="#raum" data-action="open-room" data-id="${esc(r.id)}">${number(i+1)}${esc(r.name||'Raum ohne Namen')}</a>`))}
 </section>`;
}
function syncHeader(){if(S.view!=='order')return;document.querySelectorAll('[data-header]:not([type=radio]),[data-header]:checked').forEach(el=>S.order[el.dataset.header]=el.value);}
function syncDraft(){if(S.view!=='measure'||!S.draft)return;document.querySelectorAll('[data-p]').forEach(el=>!el.closest('[data-only][hidden]')&&set(S.draft,el.dataset.p,el.dataset.p==='fabric.available_length'?(el.value===el.defaultValue?(el.dataset.originalCm===''?'':Number(el.dataset.originalCm)):el.value.trim()===''?'':Freiraum.rounded(Freiraum.n(el.value)*100)):el.dataset.present?(el.checked?el.dataset.present:'new'):el.type==='checkbox'?el.checked:el.value));}
function measureView(){
  if(!S.draft)S.draft=carriedDraft(S.order.items.at(-1));
  const p=S.draft, existing=!!S.edit;const area=S.order.work_areas.find(a=>a.id===p.area_id);if(area&&area.category!=='Polsterungen')return `<h1>Aufmaß · Arbeitsbereiche</h1>${context()}${areaChooser()}<div class="notice info">${esc(area.category)} ist vorgemerkt. Eingaben und Berechnungen sind noch nicht ausgearbeitet.</div>${stepsTable()}`;
  return `<div class="titleline measuretitle"><div><h1>Aufmaß <small>${esc(S.order.customer?.name)} · ${esc(S.order.title)} · ${esc(S.order.quote_no||'ohne Angebotsnummer')} · ${processingLabel(S.order)}</small></h1></div><div class="muted">${existing?'Position '+p.seq:'Neue Position'}</div></div>${areaChooser()}
  <div class="measure-columns"><section class="panel"><div class="panelhead"><h2>${existing?'Position '+p.seq+' bearbeiten':'Position erfassen'}</h2></div><div class="panelbody"><div class="grid two">
  <div class="presence full">${Freiraum.hasPlate(p)?`${presence('Platte vorhanden','plate_mode','existing')}`:''}${p.execution!=='K'?`${presence('Schaum vorhanden','foam_mode','existing')}`:''}${presence('Stoff vorhanden','fabric.mode','provided')}</div>
  <div class="position-head full">${field('Art *','work',p.work,{keep:true,options:artOptions(p)})}
  ${field('Ausführung *','execution',p.execution||'',{keep:true,options:executionOptions(p)})}${field('Bezeichnung','label',p.label,{keep:true})}</div>
  <div class="subsection full"><h3>Maße</h3></div><div class="grid4 full">
  ${field('Länge (cm) *','length',p.length,{keep:true,type:'decimal'})}${field('Breite (cm) *','width',p.width,{keep:true,type:'decimal'})}
  ${field('Anzahl *','quantity',p.quantity,{keep:true,type:'integer'})}${Freiraum.hasPlate(p)?`${field('Plattenstärke (cm) *','plate_thickness',p.plate_thickness,{keep:true,type:'decimal'})}`:''}
  </div>${shapeFields(p)}
  ${field('Bemerkung','remark',p.remark,{keep:true,span:'full'})}
  </div><p class="fieldhint">Neue Positionen starten mit der Angebotsvorgabe ${esc(S.order.billing)}. Abweichungen gelten nur für diese Position.</p></div></section>
  <section class="panel"><div class="panelhead"><h2>Material</h2></div><div class="panelbody"><div class="grid two">
  ${p.execution!=='K'?`<div class="subsection full"><h3>Schaumstoff</h3></div>
  ${p.r1&&p.backrest?'':field('Schaumstärke (cm) *','foam_height',p.foam_height,{keep:true,type:'decimal'})}
  <div data-only="foam-new">${p.r1&&p.backrest?'':field('Verarbeitung','foam_kind',p.foam_kind,{keep:true,options:p.id&&!p.foam_kind?[['','—'],['Normal','Normal']]:legacyOptions('Normal',p.foam_kind)})}</div>
  <div data-only="foam-new" class="searchpair full">${materialSearch('foam','Schaum suchen')}${field('Qualität','foam_article',p.foam_article,{keep:true,options:[['','Offen'],...articleList('foam').map(f=>[f.id,f.name]),...(p.foam_article&&!articleList('foam').some(a=>a.id===p.foam_article)?[[p.foam_article,p.foam_article+' · Altstand']]:[])]})}</div>
  `:''}<div class="subsection full"><h3>Stoff</h3></div><div data-only="fabric-new" class="searchpair full">${materialSearch('fabric','Stoff suchen')}
  ${field('Stoffqualität','fabric.id',p.fabric.id,{keep:true,options:catalogOptions(p.fabric)})}</div>
  ${fabricFields(p)}
  ${Freiraum.zipped(p)?field('Reißverschluss *','zip_mm',p.zip_mm,{keep:true,options:[['','Bitte wählen'],['4','4 mm'],['6','6 mm']]})+
    field('Seite *','zip_side',p.zip_side,{keep:true,options:[['','Bitte wählen'],['length','Länge'],['width','Breite']]}):''}
  </div><div class="subsection"><h3>Ergänzungen</h3></div><button data-action="position-photos">Fotos</button> <button data-action="position-services">Extras${serviceCount(p)?' ('+serviceCount(p)+')':''}</button></div></section></div>
  <div id="cutpreview" class="cutpreview"></div>
  <div class="actionbar orderbar"><button data-action="nav" data-view="order">← Angebot</button><div class="actions"><button data-action="cancel-edit" ${!S.formDirty?'disabled':''}>Verwerfen</button><button class="primary" data-action="take">Übernehmen</button><button data-action="new-position">Neue Position</button></div><button data-action="nav" data-view="summary">Zusammenfassung →</button></div>
  <div id="formerror" class="notice error" hidden></div>${stepsTable()}`;
}
function catalogOptions(f){const entries=[['','Bitte Stoff auswählen'],...articleList('fabric').map(v=>[v.id,v.name])];if(f.id&&f.mode==='new'&&!entries.some(v=>v[0]===f.id))entries.push([f.id,f.name]);return entries;}
function updateVisibility(){for(const el of document.querySelectorAll("[data-shape]"))el.hidden=!S.draft[el.dataset.shape];const p=S.draft;document.querySelectorAll('[data-only]').forEach(el=>{const k=el.dataset.only;el.hidden=!({'foam-new':p.foam_mode==='new','plate-new':p.plate_mode==='new','fabric-new':p.fabric.mode==='new','fabric-provided':p.fabric.mode==='provided'}[k]);});}
function updatePreview(){try{
 if(!S.draft.r1&&Freiraum.secondNose(S.draft)){$('cutpreview').textContent=Freiraum.missing(S.draft);return;}
 if(S.draft.r1){const p=readPosition(false),err=Freiraum.missing(p);$('cutpreview').textContent=err||'';if(err)return;Freiraum.validate(p);const c=Freiraum.cut(p);$('cutpreview').textContent=executionLabel(p)+' · Schnitt außen (B × L) '+fmt(c.width,6)+' × '+fmt(c.length,6)+' cm'+(c.strips||[]).map(s=>' · '+(s.role||'Bodenstreifen')+' '+fmt(s.width,6)+' × '+fmt(s.length,6)+' cm').join('')+' · '+p.quantity+' Stück';return;}
 const absent=[['foam_height','Schaumstärke'],['allowance','Zugabe']].filter(([k])=>!String(S.draft[k]??'').trim()).map(([,label])=>label);
 if(absent.length){$('cutpreview').textContent='Für das Schnittmaß bitte '+absent.join(' und ')+' eingeben.';return;}const p=readPosition(false);if(!p.length||!p.width){$('cutpreview').textContent='Schnittmaß = Plattenmaß + 2 × (Schaumstärke + Plattenstärke + Stoffzugabe je Seite).';return;}if(Freiraum.missing(p)){$('cutpreview').textContent=Freiraum.missing(p);return;}const c=Freiraum.cut(p);$('cutpreview').textContent=`Schnitt außen: ${fmt(c.length)} × ${fmt(c.width)} cm · Platte ${fmt(p.length)} × ${fmt(p.width)} cm · ${fmt(p.quantity,0)} Stück.`;}catch{} }
function readPosition(check=true){syncDraft();const p=clone(S.draft);if(p.r1&&p.backrest)p.foam_height=Freiraum.height(p);if(check){
    const missing=[];
    if(p.r1&&p.backrest){
      for(const [key,label] of [['top_cm','Formschaum oben'],['bottom_cm','Formschaum unten']])if(!String(p[key]??'').trim())missing.push(label);
    }else if(p.execution!=='K'&&!String(p.foam_height??'').trim())missing.push('Schaumstärke');
    if(!Freiraum.freeEdge(p)&&!String(p.allowance??'').trim())missing.push('Zugabe');
    if(missing.length)throw Error(missing.join(' und ')+' eingeben.');
  }if(p.fabric.mode==='provided')for(const key of ['rapport_kett','rapport_schuss'])if(String(p.fabric[key]??'').trim()==='')p.fabric[key]=0;if(check){for(const [flag,keys] of [['nose_length',['nose_length_cm','nose_length2_cm']],['nose_width',['nose_width_cm','nose_width2_cm']],['backrest',['top_cm','bottom_cm']]])if(p[flag])for(const key of keys){if(flag.startsWith('nose_')&&!String(p[key]??'').trim()){if(!key.endsWith('2_cm'))p[key]='';else delete p[key];continue;}if(!/^\d{1,2}(?:[.,]\d{1,2})?$/.test(String(p[key]??''))){if(key.endsWith('2_cm')&&!$('p_'+key)){noseExpansion.set(S.draft,true);render();}$('p_'+key)?.setAttribute('aria-invalid','true');$('p_'+key)?.focus();throw new Error('Zusatzmaß in cm mit höchstens zwei Stellen vor und nach dem Komma eingeben.');}}Freiraum.validate(p);}for(const k of ['length','width','quantity','plate_thickness','foam_height','allowance'])p[k]=Freiraum.n(p[k]);for(const k of ['labor_hours','foam_manual','plate_manual'])p[k]=p[k]===''||p[k]==null?null:Freiraum.n(p[k]);for(const k of ['width','rapport_kett','rapport_schuss'])p.fabric[k]=Freiraum.n(p.fabric[k]);p.fabric.price_lfm=p.fabric.price_lfm===''||p.fabric.price_lfm===null?null:Freiraum.n(p.fabric.price_lfm);if(p.fabric.mode==='provided'){p.fabric.pattern_status=statusOf(p.fabric);p.fabric.available_length=Freiraum.n(p.fabric.available_length);p.fabric.roll_id=p.fabric.roll_id||(p.fabric.id!=='provided:'?p.fabric.id:crypto.randomUUID());p.fabric.id=p.fabric.roll_id;p.fabric.name=p.fabric.provided_ref.trim()||'Bereitgestellter Stoff';p.fabric.source='Vom Kunden bereitgestellt · manuell erfasst';p.fabric.price_lfm=null;}else{p.fabric.available_length=null;p.fabric.provided_ref='';}if(Freiraum.needsFabric(p)){
    p.fabric={...emptyFabric(),mode:'new',name:'Stoff offen',width:null,available_length:null,provided_ref:''};
  }
  if(p.foam_mode==='existing'){p.foam_manual=null;p.foam_article='';}if(p.plate_mode==='existing')p.plate_manual=null;p.work=p.work.trim();p.label=p.label.trim();p.remark=p.remark.trim();if(check){
    if(!p.work)throw new Error('Arbeit / Teilbereich fehlt.');
    if((p.r1||!S.edit)&&(!allowedArts().includes(p.work)||!artRules(p.work).choices.includes(p.execution)))throw Error('Art oder Ausführung nicht freigegeben.');
    Freiraum.validate(p);}return p;}
function posLink(p,label){return `<a href="#position" data-action="edit" data-id="${esc(p.id)}">${esc(label||('P'+p.seq+' · '+[p.work,p.label].filter(Boolean).join(' · ')))}</a>`;}
// Expansion is view state. A fresh edit opens both fields if data exists.
const noseExpansion=new WeakMap();
function expandedNoses(p){return noseExpansion.get(p)??Freiraum.secondNose(p);}
function shapeFields(p){
 const rules=artRules(p.work);
 const showNose=rules.nose&&!Freiraum.zipped(p)||p.nose,showForm=rules.form||p.backrest;
 if(!showNose&&!showForm)return '';
 const expanded=expandedNoses(p);
 const check=(key,label)=>field(label,key,!!p[key],{type:'checkbox'});
 const cm=(key,label)=>field(label+' (cm)',key,p[key]??'',{keep:true,type:'decimal'});
 const side=(key,label)=>`<div>${check(key,'An der '+label)}${p[key]?cm(key+'_cm','Polsternase '+label):''}</div>`;
 const second=(key,label)=>p.r1&&(key==='nose_width'?Freiraum.cloth(p)==='C':Freiraum.cloth(p)==='D')?'':`<div>${p[key]?cm(key+'2_cm','2. Polsternase '+label):''}</div>`;
 return `<fieldset class="full special"><legend>Sonderformen</legend>
 <div class="shape-switch">${showNose?check('nose','Polsternase'):''}${showForm?check('backrest',p.r1?'Formschaum':'Formlehne'):''}</div>
 ${p.nose?`<section class="special-card nose-card"><strong>Lage der Polsternase</strong>
 <div>${side('nose_length','Länge')}${p.execution==='B'?'':side('nose_width','Breite')}</div>
 ${p.execution==='B'?'':`<div id="moreNoses"  ${expanded?'':'hidden'}>${expanded?second('nose_length','Länge')+second('nose_width','Breite'):''}</div>
 <button type="button" class="more-noses" data-action="more-noses" aria-expanded="${expanded}" aria-controls="moreNoses">${expanded?'Weitere Polsternasen ausblenden':'Weitere Polsternasen'}</button>`}</section>`:''}
 ${p.backrest?`<section class="special-card"><strong>${p.r1?'Formschaum':'Maße der Formlehne'}</strong><div>${cm('top_cm','Oben')}${cm('bottom_cm','Unten')}</div>${p.r1?'':'<small>Maße zur Dokumentation. Berechnung weiterhin rechteckig.</small>'}</section>`:''}</fieldset>`;
}
function shapeChange(key){
 const p=S.draft, clear=[];
 if(key==='nose'&&!p.nose){p.nose_length=p.nose_width=false;noseExpansion.delete(p);}
 for(const k of ['nose_length','nose_width'])if((key==='nose'||key===k)&&!p[k])clear.push(k+'_cm',k+'2_cm');
 if(key==='backrest'&&!p.backrest)clear.push('top_cm','bottom_cm');
 for(const k of clear)if(k.endsWith('2_cm'))delete p[k];else p[k]='';
 if(clear.length){S.order.keep_fields=S.order.keep_fields.filter(k=>!clear.includes(k));S.orderDirty=true;}
 if(key==='backrest'&&p.r1){p.foam_height='';S.order.keep_fields=S.order.keep_fields.filter(k=>k!=='foam_height');changeArt(p);}
 render();$('p_'+key)?.focus({preventScroll:true});
}
function tabulate(headers,rows){return `<div class="tablewrap"><table><thead><tr>${headers.map(h=>'<th>'+esc(h)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;}
function partLabel(p){
 return [p.work,p.label,p.r1&&p.execution!=='glatt'&&p.execution!=='K'?executionLabel(p):'',p.r1&&p.backrest?'Formschaum':''].filter(Boolean).join(' · ');
}
function partMaterial(p){
 const parts=[esc(p.fabric.name)];
 if(Freiraum.hasPlate(p))parts.push('Platte '+(p.plate_mode==='new'?'neu':'vorhanden'));
 if(p.execution!=='K')parts.push('Schaum '+(p.foam_mode==='new'?'neu':'vorhanden')+' · '+fmt(p.foam_height)+' cm');
 if(Freiraum.zipped(p))parts.push(p.zip_mm+' mm Reißverschluss · '+fmt(p[p.zip_side])+' cm');
 return parts.join(' · ');
}
function stepsTable(){return `<section class="panel"><div class="panelhead"><h2>Aufmaßpositionen · ${S.order.items.length}</h2></div>${tabulate(['Position','Art und Bezeichnung','Plattenmaße','Anzahl','Material'],S.order.items.map(p=>[p.seq,posLink(p,partLabel(p)),fmt(p.length)+' × '+fmt(p.width)+' cm',p.quantity,partMaterial(p)]))}</section>`;}
function summaryView() {
 const o = S.order, closed = o.processing_status === 'completed';
 const groups = Freiraum.summary(o.items);
 const rows = groups.map(g => {
   const p = g.position;
   const originals = g.steps.map(n => o.items.find(item => item.seq === n));
   const action = originals.length===1 ? `data-action="edit" data-id="${esc(p.id)}"` : `data-action="choose-position" data-steps="${g.steps.join(',')}"`;
   return [`<a href="#position" class="row-action" ${action}>${g.steps.map(n=>'P'+n).join(', ')} · ${esc(partLabel(p))}</a>`,
           g.quantity+' Stück',fmt(p.length)+' × '+fmt(p.width)+' cm',Freiraum.hasPlate(p)?fmt(p.plate_thickness)+' cm':'—',p.execution==='K'?'—':fmt(p.foam_height)+' cm',esc(p.fabric.name)];
 });
 return `<h1>Zusammenfassung</h1><div class="context summaryhead"><div>Kunde <b>${esc(o.customer.name)}</b> · Angebot <b>${esc(o.title)}</b> · Angebotsnummer <b>${esc(o.quote_no||'offen')}</b></div><div>Status <b class="${closed?'closed':'opened'}">${processingLabel(o)}</b></div></div>
 <section class="panel summary-rows">${tabulate(['Art und Bezeichnung','Anzahl','Plattenmaße','Plattenstärke','Schaumstoffstärke','Stoffbezeichnung'],rows)}</section><div class="actionbar orderbar"><button data-action="nav" data-view="measure">← Aufmaß</button><button data-action="nav" data-view="cut">Zuschnitte →</button></div>`;
}
document.addEventListener('click', e => {
 if (!e.target.closest('button,a')) e.target.closest('.summary-rows tbody tr')?.querySelector('.row-action')?.click();
});
function pieceRows(page){
 if(page.band?.count>1){
   const {band:b}=page;
   return page.row.pieces.map((p,i)=>{
     if(!Workshop.visible(p,b))return '';
     const refs=page.originalPieces.filter(q=>q.x===p.x&&q.y===p.y);
     const seq=[...new Set(refs.map(q=>q.position.seq))].join(', ');
     const origin=' · ab links '+fmt(p.x,6)+' cm · ab oben '+fmt(p.y,6)+' cm';
     return '<tr><td>T'+(i+1)+(p.strip?' · '+(p.role||'Bodenstreifen'):'')+' · P'+seq+origin+'</td><td>'+
       refs.length+' × '+fmt(p.strip&&p.rotated?p.width:p.length,6)+' × '+fmt(p.strip&&p.rotated?p.length:p.width,6)+' cm</td><td>'+(p.strip||!Freiraum.hasPlate(p.position)?'—':fmt(p.position.length,6)+' × '+fmt(p.position.width,6)+' cm')+'</td><td>'+(p.rotated?'90° gedreht':'wie erfasst')+'</td></tr>';
   }).join('');
 }
 const parts=new Map();
 for(const p of page.originalPieces||page.row.pieces){const key=JSON.stringify([p.position.id,p.role,!!p.strip,p.rotated,p.length,p.width]);if(!parts.has(key))parts.set(key,{p,count:0});parts.get(key).count+=page.originalPieces?1:page.repetitions;}
 return [...parts.values()].map(({p,count})=>`<tr><td>P${p.position.seq} · ${p.strip?(p.role||'Bodenstreifen'):esc(p.position.label||p.position.work)}</td><td>${count} × ${fmt(p.strip&&p.rotated?p.width:p.length)} × ${fmt(p.strip&&p.rotated?p.length:p.width)} cm</td><td>${p.strip||!Freiraum.hasPlate(p.position)?'—':count+' × '+fmt(p.position.length)+' × '+fmt(p.position.width)+' cm'}</td><td>${p.rotated?'90° gedreht':'wie erfasst'}</td></tr>`).join('');
}

function sectionOrder(plan){
 const keys=JSON.parse(plan.canonical);
 return plan.rows.map(row=>keys.indexOf(JSON.stringify([row.height,row.pieces.map(p=>[p.position.id,p.rotated,p.x,p.y,p.width,p.length]).sort()])));
}
async function commitVariant(g,raw){
 const previous=S.order,copy=clone(previous);
 let plan=g.plan,group=g;
 if(plan.proposal){
   const id=crypto.randomUUID();
   copy.items=Freiraum.alter(copy.items,plan.proposal,id);
   copy.items.forEach((p,i)=>p.seq=i+1);
   group=Freiraum.groupFabrics(copy.items,new Set([...Object.keys(copy.cut_choices),...Object.keys(copy.fabric_overrides)])).find(x=>x.key===g.key);
   const result=await solveForRestore(group);
   // Match physical geometry including ownership, even after the split's new UUID.
   const signature=v=>JSON.stringify(v.rows.map(r=>[r.height,r.pieces.map(b=>[b.position.id.endsWith('-split')?id:b.position.id,b.rotated,b.x,b.y,b.width,b.length]).sort()]));
   const target=signature(plan);
   plan=result.variants.find(v=>!v.proposal&&signature(v)===target);
   must(plan,'Zuschnitt nach dem Wechsel prüfen. Änderung nicht gespeichert.');
 }
 const stock=group.fabric.mode==='provided';
 const test=Freiraum.quantities(group,plan,stock?group.fabric.available_length/100:raw);
 if(stock||raw!=null||test.stripError)must(test.valid,test.stripError||(stock?'Vorrat zu kurz.':'Die Bestellung muss den ausgewählten Schnittbedarf decken.'));
 if(!stock){
   if(raw==null)delete copy.fabric_overrides[g.key];
   else copy.fabric_overrides[g.key]=Freiraum.n(raw);
 }
 copy.cut_choices[g.key]={input_key:Freiraum.planKey(group),id:plan.id,canonical:plan.canonical,
    ...(group.items.some(Freiraum.needsStrips)?{sections:sectionOrder(plan)}:{})};
 S.order=copy;
 try{await persist();}catch(error){S.order=previous;throw error;}
 if(g.plan.proposal){planCache.clear();S.edit=null;S.draft=null;previewChoices.clear();}
}
function plans(){
 return Freiraum.orderedFabrics(S.order).map(g=>{
  const input=Freiraum.planKey(g);let result=planCache.get(input);
  if(!result){result={status:'pending',variants:[],message:'Zuschnittvarianten werden im Hintergrund gesucht …'};planCache.set(input,result);startSearch(input,g);}
  const saved=S.order.cut_choices[g.key];const chosen=saved?.input_key===input?result.variants.find(p=>p.canonical===saved.canonical||p.legacyKeys?.includes(saved.canonical)):null;
  const previewId=previewChoices.get(input);const preview=result.variants.find(p=>p.id===previewId)||chosen||result.variants.find(v=>!v.proposal)||result.variants[0];
  const plan=preview?clone(preview):{status:result.status,message:result.message,length:null,rows:[]};
  if(preview&&!preview.proposal){const byId=new Map(g.items.map(p=>[p.id,p]));for(const row of plan.rows)for(const p of row.pieces)p.position=byId.get(p.position.id);}
  const quantity=g.fabric.mode==='provided'?g.fabric.available_length/100:S.order.fabric_overrides[g.key];
  const q=Freiraum.quantities(g,plan,preview!==chosen&&g.fabric.mode!=='provided'?null:quantity);
  const committed=Freiraum.quantities(g,chosen||{status:"open",length:null},quantity);return {...g,input,result,plan,q,chosen,committed,confirmed:!!chosen&&committed.valid&&committed.manual,stale:!!saved&&!chosen&&result.status==='ok',previewOnly:!!preview&&!chosen||!!chosen&&preview?.canonical!==chosen.canonical};
});}

function warnings(g){const a=[];if(g.q.stripError)a.push(g.q.stripError);if(g.plan.status!=='ok')a.push(g.plan.message);if(g.q.shortage)a.push('Die manuelle Menge ist kürzer als der aktuelle Zuschnittvorschlag. Dafür liegt kein passender Plan vor.');if(g.q.exceeded)a.push('Die verwendete Menge überschreitet die verfügbare Stofflänge.');return a;}
function sourceNumber(value){
 if(typeof value==='number')return Number.isFinite(value)&&value>=0?value:null;
 if(typeof value!=='string'||! /^\d+(?:[.,]\d+)?$/.test(value.trim()))return null;
 const n=Number(value.trim().replace(',','.'));return Number.isFinite(n)?n:null;
}

function shown(value,unit,precision=4){
 if(unit.startsWith('€'))return value==null?'offen':moneyText(value)+unit.slice(1).replace(' brutto','');
 return value==null?'offen':fmt(value,precision)+' '+unit;
}

function plateArea(p){return p.length*p.width*p.quantity/10000;}

function sourceRate(records,billing){
 const name=billing==='FA'?'facharbeiter':billing==='FaR'?'facharbeiter regie':'';
 return records.find(r=>r.sheet==='Stundensätze'&&r.name.toLocaleLowerCase('de')===name)?.value??null;
}

function workButton(o){
 return !workVersion(o)&&S.sources.versions.work?'<p>Für dieses ältere Angebot fehlt der Arbeitsquellenstand.</p><button data-action="attach-work">Aktuellen Arbeitsquellenstand für dieses Angebot übernehmen</button>':!workVersion(o)?'<p>Für dieses Angebot fehlt die Arbeitsquelle. Zuerst unter Einstellungen importieren.</p>':'';
}

function moneyText(value){
 return value==null?'offen':Number(value).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
}

function discountPercent(value,gross){
  if(gross===null||value===null)return '';
  if(gross===0n)return value===0n?'0.00':'';
  return currency(roundedRatio(value*10000n,gross));
}
function discountInput(raw){
  const text=raw.trim().replace(',','.');
  return /^\d+(?:\.\d{1,2})?$/.test(text)?decimal(text):null;
}
let discountWrite=Promise.resolve();
let discountEdit=0;
const isDiscount=el=>el?.id==='billDiscount'||el?.id==='billPercent';

function discountPair(input){
  const gross=cents(decimal(S.order.valuation?.gross));
  const value=discountInput(input.value);
  if(!value)return null;
  if(input.id==='billPercent'){
    if(!gross||value.n>100n*value.d)return null;
    return {euros:currency(roundedRatio(gross*value.n,100n*value.d)),percent:input.value};
  }
  const amount=cents(value);
  if(amount>0n&&(gross===null||amount>gross))return null;
  return {euros:currency(amount),percent:discountPercent(amount,gross)};
}
function showDiscount(){
  const value=cents(decimal(S.order.discount??0));
  $('billDiscount').value=currency(value);
  $('billPercent').value=discountPercent(value,cents(decimal(S.order.valuation?.gross)));
  delete $('billDiscount').dataset.unsaved;
}
// Select the existing value on first entry without changing data or triggering input.
let selectOnClick=null;
function replaceable(el){
  return el?.matches?.('input:not([type]),input[type=text],input[type=email],input[type=search],textarea')&&
    !el.readOnly&&!el.disabled&&el.value!==''&&!isDiscount(el)&&!el.closest('#mailEditor');
}
document.addEventListener('pointerdown',e=>{
  selectOnClick=replaceable(e.target)&&e.target!==document.activeElement?e.target:null;
},true);
document.addEventListener('focusin',e=>{
  if(replaceable(e.target))e.target.select();
});
document.addEventListener('click',e=>{
  if(e.target===selectOnClick&&document.activeElement===e.target&&replaceable(e.target))e.target.select();
  selectOnClick=null;
},true);
document.addEventListener('focusin',event=>{
  if(!isDiscount(event.target))return;
  if($('billDiscount').dataset.unsaved!=='true')event.target.value='';
  $('discountStatus').textContent='';
});
document.addEventListener('input',event=>{
  const input=event.target;
  if(!isDiscount(input))return;
  discountEdit++;
  const pair=discountPair(input);
  if(input.id==='billPercent')$('billDiscount').value=pair?.euros??'';
  else $('billPercent').value=pair?.percent??'';
  $('billDiscount').dataset.unsaved='true';
});
document.addEventListener('keydown',event=>{
  if(isDiscount(event.target)&&event.key==='Enter'){
    event.preventDefault();
    event.target.blur();
  }
});
document.addEventListener('focusout',event=>{
  const input=event.target;
  if(!isDiscount(input)||S.view!=='calc'||!$('billDiscount'))return;
  const edit=++discountEdit;
  const empty=!input.value.trim();
  const pair=discountPair(input);
  const orderId=S.order.id;
  discountWrite=discountWrite.then(async()=>{
    if(S.order?.id!==orderId||S.view!=='calc')return;
    let message='',failed=false;
    try{
      if(!empty){
        if(!pair)throw Error('Rabatt ungültig. Bis zu zwei Nachkommastellen und höchstens 100 % der Bruttosumme eingeben.');
        if(cents(decimal(S.order.discount??0))!==cents(decimal(pair.euros))){
          const old=S.order.discount;
          S.order.discount=pair.euros;
          try{await persist(false);}catch(error){S.order.discount=old;failed=true;throw error;}
          const container=document.createElement('div');
          container.innerHTML=totalsPanel(S.order);
          document.querySelector('.bill .totals').replaceWith(container.querySelector('.totals'));
          if(S.order.valuation?.total!=null)document.querySelector('.bill .notice')?.remove();
          $('footer').textContent=footerText();
          message='Rabatt gespeichert.';
        }
      }
    }catch(error){
      message=error.message+' Bisheriger Rabatt gilt weiter.';
      toast(message,true);
    }finally{
      if(edit===discountEdit&&$('billDiscount')){
        const next=document.activeElement;
        if(!failed){
          showDiscount();
          if(isDiscount(next))next.value='';
        }else $('billDiscount').dataset.unsaved='true';
        $('discountStatus').textContent=message;
      }
    }
  });
});
function totalsPanel(o){
  const result=displayTotals(o)||{};
  const missing=Object.keys(result.areas||{}).filter(k=>result.areas[k]==null).map(k=>k==='Stoff'?'Stoffe':k);
  const fields=[];
  if(Number(o.discount)>0)fields.push(['Rabatt','net_discount']);
  fields.push(['Gesamt netto','net'],['MwSt. (20 %)','tax'],['Gesamt brutto','total']);
  const gross=cents(decimal(result.gross));
  const percent=discountPercent(cents(decimal(o.discount??0)),gross);
  return `<section class="panel bill"><div class="panelbody">
    ${missing.length?`<p class="notice">Unvollständig · Angaben offen für ${esc(missing.join(', '))}.</p>`:result.total==null?'<p class="notice">Gesamtbetrag offen · gespeicherten Rabatt prüfen.</p>':''}
    <dl class="totals">${fields.map(([label,key])=>`<dt>${label}</dt><dd>${moneyText(result[key])}</dd>`).join('')}</dl>
    <div class="discount-fields">
      <label>Rabatt in €<input id="billDiscount" inputmode="decimal" value="${esc(o.discount??'0.00')}"></label>
      <label>Rabatt in %<input id="billPercent" inputmode="decimal" value="${percent}" ${gross===null||gross===0n?'disabled':''}></label>
      <span role="status" id="discountStatus"></span>
    </div>

    </div></section>`;
}
function changeRollLength(order,fabric,cm){
 const id=fabric.roll_id||fabric.id;
 const same=p=>p.fabric.mode==='provided'&&(p.fabric.roll_id||p.fabric.id)===id;
 const members=order.items.filter(same);
 if(!id||id==='provided:'||members.length>1&&!fabric.roll_id)throw new Error('Bahnzuordnung nicht eindeutig. Die ursprünglichen Positionen prüfen.');
 const before=Freiraum.groupFabrics(members);
 if(order.section2){
   if(members.every(p=>p.fabric.available_length===cm))return;
   const prior=clone(order);
   members.forEach(p=>p.fabric.available_length=cm);
   invalidateChangedCuts(prior,order);return;
 }
 members.forEach(p=>p.fabric.available_length=cm);
 const after=Freiraum.groupFabrics(members);
 if(before.length===1&&after.length===1){
   const key=before[0].key,saved=order.cut_choices[key];
   if(saved&&saved.input_key===Freiraum.planKey(before[0])){
     delete order.cut_choices[key];
     order.cut_choices[after[0].key]={...saved,input_key:Freiraum.planKey(after[0])};
   }
 }
}

async function saveRoll(g,input){
 const cm=Freiraum.rounded(Freiraum.n(input.value)*100);
 if(!input.value.trim()||!Number.isFinite(cm)||cm<.1||cm>100000)throw new Error('Gültigen Vorrat von 0,001 bis 1.000 lfm eingeben.');
 const old=clone(S.order);
 try{changeRollLength(S.order,g.fabric,cm);await persist(false);}catch(e){S.order=old;throw e;}
 S.amountKey=null;render();
}
function planSections(plan,width){
  // With continued sections, match the PDF order even when different sections repeat later.
 const split=plan.rows.some(r=>r.pieces.some(b=>b.strip)||Workshop.windows(r.height,width).length>1);
 return split?Workshop.sections(plan,width).map(({row,count})=>({
   row,consecutive:true,repetitions:count,originalPieces:Array.from({length:count},()=>row.pieces).flat()
 })):Freiraum.pages(plan);
}
function detailPages(g){
 if(!g.q.valid)return [{g,blocked:true}];
 return planSections(g.q.layout||g.plan,g.fabric.width).flatMap((page,index,list)=>
    Workshop.detailWindows(page.row,g.fabric.width).map(band=>({g,...page,band,section:index+1,
      last:index===list.length-1&&band.index===band.count-1})));
}
function moveCut(delta){
  if(!protectForm())return;
  const groups=plans();
  const index=Math.max(0,groups.findIndex(g=>g.key===S.cutKey));
  if(!groups.length)return;
  if(S.cutDetail)S.page=Math.max(0,Math.min(detailPages(groups[index]).length-1,S.page+delta));
  else S.cutKey=groups[Math.max(0,Math.min(groups.length-1,index+delta))].key;
  render();
}
function cutStatus(g){
  if(g.fabric.mode==='provided'){
    if(g.chosen&&g.committed.valid)return '✓ Vorrat reicht';
    if(g.committed.shortage||(!g.chosen&&g.result.variants.length&&
       g.result.variants.every(v=>v.length>g.fabric.available_length+1e-7)))return 'Vorrat zu kurz';
  }else if(g.chosen&&g.committed.valid&&g.committed.manual){
    return '✓ Abgeschlossen';
  }
  return 'Offen';
}
function openFabricNotice(){
  const blocked=S.order.items.filter(p=>Freiraum.needsFabric(p)&&!p.r1&&Freiraum.secondNose(p));
  const extra=blocked.map(p=>`<div class="notice">${posLink(p)} · ${esc(Freiraum.missing(p))}</div>`).join('');
  const positions=S.order.items.filter(Freiraum.needsFabric);
  if(!positions.length)return '';
  return extra+`<div class="notice missing-fabric">Stoffbedarf offen · ${positions.map(p=>posLink(p,'P'+p.seq)).join(', ')} · Stoff im Aufmaß ergänzen.</div>`;
}
function cutOverview(groups,current){
  return `<nav class="fabric-tabs" aria-label="Stoffzuschnitte">${groups.map((g,index)=>{
    const status=cutStatus(g);
    return `<button data-action="variant-view" data-index="${index}" aria-current="${g.key===current}">
      <b>${esc(g.fabric.name)}</b><span class="${status.startsWith('✓')?'complete':''}">${status}</span></button>`;
  }).join('')}</nav>`;
}
const platesButton='<button data-action="nav" data-view="plates">Platten</button>';
function cutView(){
  const groups=plans();
  const index=Math.max(0,groups.findIndex(g=>g.key===S.cutKey));
  const g=groups[index];
  if(!g)return `<div class="titleline"><h1>Zuschnitte</h1></div>
    <div class="overview-head"><h2>Variantenübersicht</h2>${platesButton}</div>
    ${openFabricNotice()||'<div class="empty">Noch kein Stoff erfasst.</div>'}`;
  S.cutKey=g.key;
  const heading=`<div class="titleline"><div><h1>Zuschnitte</h1>
    <span class="muted">${esc(S.order.customer.name)} · ${esc(S.order.order_no||S.order.title)} · ${date(S.order.updated)}</span></div>
    <div class="actions">
    <button data-action="nav" data-view="calc">${S.planReturn===S.order.id?'← Zurück zur Kalkulation':'Kalkulation →'}</button></div></div>
    ${cutOverview(groups,g.key)}${openFabricNotice()}`;
  if(!S.cutDetail||!g.chosen)return heading+variantControls(g,index,groups.length);
  if(g.q.layout)g.q.reserve=g.q.remaining;
  const pages=detailPages(g);
  S.page=Math.max(0,Math.min(S.page,pages.length-1));
  const page=pages[S.page];
  return heading+`<section class="panel cut-detail">
    <div class="detail-head"><button data-action="cut-back">← Variantenübersicht</button>${platesButton}
      <strong class="detail-variant">Variante ${g.result.variants.indexOf(g.chosen)+1} · ${g.confirmed?'bestätigt':'Bestätigung offen'}</strong>
      </div>
        ${page.blocked?`<div class="panelbody"><h2>Für diese Menge liegt kein verwendbarer Zuschnittplan vor.</h2>${warnings(g).map(m=>`<div class="notice error">${esc(m)}</div>`).join('')}<p>Der Materialbedarf kann in der Kalkulation bewusst manuell erfasst werden. Es wird kein scheinbar passender Zuschnitt außerhalb der Stoffbahn gezeichnet.</p></div>`:`<div class="diagramlayout"><div class="drawing">${draw(page)}</div><aside><div class="repeat"><strong>${page.band.index?'Fortsetzung':page.repetitions+'× ausführen'}</strong></div><p class="smalltext">${page.last&&g.q.reserve>0?fmt(g.q.reserve)+' cm Reserve einmal am Bahnende.':g.q.reserve===0?'Keine zusätzliche Endreserve.':'Endreserve auf der letzten Ansichtsseite dieses Stoffes.'}</p>${cutLegend(page)}</aside></div><div class="tablewrap"><table><thead><tr><th>Teil</th><th>Schnitt L × B</th><th>Platte L × B</th><th>Ausrichtung</th></tr></thead><tbody>${pieceRows(page)}</tbody></table></div>`}
    <div class="pager detail-pager"><button data-action="page" data-delta="-1" ${S.page===0?'disabled':''}>← Zurück</button>
    <button data-action="cut-back">Zur Übersicht</button><span>Seite ${S.page+1} von ${pages.length}</span><button data-action="page" data-delta="1" ${S.page===pages.length-1?'disabled':''}>Weiter →</button></div></section>`;}
// All rectangles are in cm. The two patterned bands and the nose are
// illustrative edge allowances, not an instruction on which side to upholster.
const cutStyles={
 plate:['Plattenfläche','#cdcdcd',null],foam:['Schaum',null,[]],
 thickness:['Plattenstärke',null,[1,1.6]],allowance:['Zugabe',null,[6,2,1,2]],
 nose:['Polsternase','#e1e1e1',[3,2]],kett:['Kett','#ededed',[7,2]],
 schuss:['Schuss','#dadada',[1,2,1,2,5,2]],waste:['Verschnitt und Reserve','#f5f5f5',null]
};
function cutLayers(piece){
 if(piece.position.r1){
   const p=piece.position;
   if(piece.strip)return [{key:'plate',rect:[0,0,piece.width,piece.length],fill:'#f3cb86'}];
   const q=Freiraum.cut(p,piece.rotated),layers=[],m=Freiraum.cloth(p)==='B'?p:Freiraum.size(p);
   function put(key,x,y,w,h){
     if(w<=1e-7||h<=1e-7)return;
     const [label,fill,dash]=cutStyles[key];
     layers.push({key,label,fill,dash,rect:[x,y,w,h].map(Freiraum.rounded)});
   }
   const w=piece.rotated?p.length:p.width,h=piece.rotated?p.width:p.length;
   const mw=piece.rotated?m.length:m.width,mh=piece.rotated?m.width:m.length;
   const x=(q.rawWidth-mw)/2,y=(q.rawLength-mh)/2;
   put('plate',x,y,w,h);put('nose',x,y+h,mw,mh-h);put('nose',x+w,y,mw-w,h);
   if(p.execution==='glatt'&&!p.backrest){
     for(const [key,r] of [['foam',p.foam_height],['thickness',p.foam_height+p.plate_thickness],['allowance',q.margin]])
       put(key,x-r,y-r,mw+2*r,mh+2*r);
   }else put('allowance',0,0,q.rawWidth,q.rawLength);
   put(piece.rotated?'schuss':'kett',0,q.rawLength,q.width,q.length-q.rawLength);
   put(piece.rotated?'kett':'schuss',q.rawWidth,0,q.width-q.rawWidth,q.rawLength);
   return layers;
 }
 const p=piece.position,m=Freiraum.size(p),q=Freiraum.cut(p),a=q.margin;
 const h=+p.foam_height,t=+p.plate_thickness,k=+p.fabric.rapport_kett||0,s=+p.fabric.rapport_schuss||0;
 const layers=[];
 function add(key,x,y,w,l){
   if(w<=0||l<=0)return;
   const [label,fill,dash]=cutStyles[key];
   const rect=piece.rotated?[q.length-y-l,x,l,w]:[x,y,w,l];
   layers.push({key,label,fill,dash,rect:rect.map(Freiraum.rounded)});
 }
 const inset=(key,r)=>add(key,a-r,a-r,m.width+2*r,m.length+2*r);
 add('plate',a,a,p.width,p.length);
 add('nose',a,a+p.length,m.width,Freiraum.rounded(m.length-p.length));
 add('nose',a+p.width,a,Freiraum.rounded(m.width-p.width),p.length);
 inset('foam',h);inset('thickness',h+t);inset('allowance',a);
 add('kett',0,q.length-k,q.width,k);
 add('schuss',q.width-s,0,s,q.length-k);
 return layers;
}
function screenFill(key,fill){
 return fill==='#f3cb86'?fill:key==='plate'?'#c7e1f4':key==='waste'?'#ddf0d7':fill;
}
function cutLegend(page){
 const sample=key=>{
   const [label,fill,dash]=cutStyles[key];
   return `<svg width="32" height="14" aria-hidden="true"><rect x="1" y="1" width="30" height="12" fill="${screenFill(key,fill)||'none'}" stroke="${fill?'#999':'none'}"/>${dash?`<path d="M1 7H31" stroke="black" stroke-dasharray="${dash.join(' ')}"/>`:''}</svg> ${label}`;
 };
 const seen=new Set(),parts=[];
 for(const b of page.originalPieces){
   if(page.band&&!Workshop.visible(b,page.band))continue;
   const p=b.position,key=p.id+'-'+b.rotated+'-'+!!b.strip+'-'+b.role;
   if(seen.has(key))continue;
   seen.add(key);
   if(b.strip){parts.push('<p>'+esc(b.role||'Bodenstreifen')+' · P'+p.seq+' · L × B '+fmt(b.rotated?b.width:b.length,6)+' × '+fmt(b.rotated?b.length:b.width,6)+' cm</p>');continue;}
   const m=Freiraum.size(p),axis=b.rotated?['↔','↕']:['↕','↔'];
   const value=(k,v)=>`<p>${sample(k)} ${fmt(v,6)} cm</p>`;
   parts.push(`<div class="cut-part"><b>P${p.seq} · ${b.rotated?'90°':'0°'}</b>
     ${p.execution==='K'?'':value('foam',p.foam_height)}${Freiraum.hasPlate(p)?value('thickness',p.plate_thickness):''}${Freiraum.freeEdge(p)?'':value('allowance',p.allowance)}
     ${p.nose?`<p>${sample('nose')} L ${fmt(m.length-p.length)} / B ${fmt(m.width-p.width)} cm</p>`:''}
     ${['kett','schuss'].map((k,i)=>`<p>${sample(k)} ${axis[i]} ${fmt(p.fabric['rapport_'+k],6)} cm</p>`).join('')}</div>`);
 }
 return `<section class="legend"><h3>Legende</h3><p>${page.originalPieces.some(b=>!b.strip&&Freiraum.hasPlate(b.position))?sample('plate'):''}</p><p>${sample('waste')}</p>${parts.join('')}<p class="smalltext muted">Lage der Zuschläge schematisch.</p></section>`;
}
function draw(page){const {g,row}=page;const scale=1.7,ox=92,oy=72,fw=g.fabric.width*scale;const band=page.band||{from:0,to:row.height,count:1},split=band.count>1;const reserve=page.last&&band.to===row.height&&g.q.reserve<=Math.max(70,g.fabric.width*.6)?g.q.reserve:0;const gap=reserve&&page.repetitions>1?20:0;const h=(band.to-band.from)*scale;const rh=reserve*scale;const vh=oy+h+gap+rh+45;const vw=ox+fw+70;
 // Keep dimension labels readable when a large end reserve scales down the drawing.
 const fontSize=Math.max(12,Math.min(21,Math.round(vh/29)));
 const line=(a,b,c,d,dash='')=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#192327" stroke-width=".8" ${dash?`stroke-dasharray="${dash}"`:''}/>`;const text=(x,y,t,extra='')=>`<text x="${x}" y="${y}" fill="#192327" font-size="${fontSize}" ${extra}>${esc(t)}</text>`;const rect=(x,y,w,l,fill,stroke='none',dash='')=>`<rect x="${x}" y="${y}" width="${Math.max(0,w)}" height="${Math.max(0,l)}" fill="${fill}" stroke="${stroke}" stroke-width=".8" ${dash?`stroke-dasharray="${dash}"`:''}/>`;const hdim=(x1,x2,y,t)=>line(x1,y,x2,y)+line(x1,y-3,x1,y+3)+line(x2,y-3,x2,y+3)+text((x1+x2)/2,y-6,t,'text-anchor="middle"');let svg=hdim(ox,ox+fw,26,fmt(g.fabric.width)+' cm Stoffbreite');svg+=line(ox-24,oy,ox-24,oy+h)+line(ox-28,oy,ox-20,oy)+line(ox-28,oy+h,ox-20,oy+h)+text(ox-32,oy+h/2,fmt(Freiraum.rounded(band.to-band.from),6)+' cm',`text-anchor="middle" transform="rotate(-90 ${ox-32} ${oy+h/2})"`);svg+=rect(ox,oy,fw,h,'#ddf0d7');const free=g.fabric.width-row.used;if(free>0)svg+=rect(ox+row.used*scale,oy,free*scale,h,'#ddf0d7');if(split){
   // Only the occupied parts of other views are hatched. Free stock stays green.
   const bands=Workshop.detailWindows(row,g.fabric.width);
   const legend=new Map();
   for(const p of row.pieces){
     if(Workshop.visible(p,band))continue;
     const start=Math.max(band.from,p.y),stop=Math.min(band.to,Freiraum.rounded(p.y+p.length));
     if(stop<=start)continue;
     const prior=bands.findIndex(b=>Workshop.visible(p,b))<band.index;
     const id=prior?'prior':'next',label=prior?'vorherige Ansicht':'folgende Ansicht';
     const x=ox+p.x*scale,y=oy+(start-band.from)*scale,w=p.width*scale,l=(stop-start)*scale;
     const fill='url(#'+id+')';
     if(!legend.has(id)){
       legend.set(id,label);
       svg+=`<defs><pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="#f3f6f7"/><path d="${prior?'M0 7L7 0':'M0 0L7 7'}" stroke="#79909a" stroke-width="1"/></pattern></defs>`;
     }
     svg+='<g class="other-view" data-owner="'+id+'"><title>'+label+'</title>'+rect(x,y,w,l,fill,'#456371','2 3');
     if(w>92&&l>17){
       svg+=rect(x+w/2-46,y+l/2-8,92,16,'white')+text(x+w/2,y+l/2+3.5,label,'text-anchor="middle" style="font-size:10px;font-weight:600"');
     }
     svg+='</g>';
   }
   const keyWidth=Math.min(122,(vw-12)/legend.size);
   let left=(vw-keyWidth*legend.size)/2;
   for(const [id,label] of legend){
     svg+=rect(left,41,16,12,'url(#'+id+')','#456371','2 3')+text(left+21,51,label,'style="font-size:'+Math.min(11,(keyWidth-24)/9)+'px;font-weight:600"');
     left+=keyWidth;
   }
 }
 for(const [slot,p] of row.pieces.entries()){
  if(!Workshop.visible(p,band))continue;
  const at=p.position;const x=ox+p.x*scale,py=oy+(p.y-band.from)*scale;svg+=rect(x,py,p.width*scale,p.length*scale,'white','#333');
 for(const {key,rect:[dx,dy,w,l],fill,dash} of cutLayers(p)){
   svg+='<g data-layer="'+key+'">'+rect(x+dx*scale,py+dy*scale,w*scale,l*scale,screenFill(key,fill)||'none',dash?'#192327':'none',dash?.join(' ')||'')+'</g>';
 }
 const refs=[...new Set(page.originalPieces.filter(b=>b.x===p.x&&b.y===p.y).map(b=>b.position.seq))];
 const [dx,dy,w,l]=cutLayers(p).find(a=>a.key==='plate').rect;
 const start=Math.max(oy,py+dy*scale),end=Math.min(oy+h,py+(dy+l)*scale);
  const pw=w*scale,ph=end-start,cx=x+(dx+w/2)*scale,cy=(start+end)/2;
  if(ph<=0)continue;
  if(p.strip){
    const t='P'+at.seq+' · '+fmt(p.rotated?p.width:p.length,6)+' × '+fmt(p.rotated?p.length:p.width,6)+' cm';
    svg+=text(cx,cy+Math.min(3,Math.min(pw,ph)*.2),t,`text-anchor="middle" style="font-size:${Math.min(11,Math.min(pw,ph)*.65,(Math.max(pw,ph)-3)/(t.length*.59))}px" transform="rotate(${ph>pw?-90:0} ${cx} ${cy})"`);
    continue;
  }
 if(!split&&!p.y&&p.width*scale/fontSize>4)svg+=hdim(x,x+p.width*scale,53,fmt(p.width)+' cm');
 const label=(split?'T'+(slot+1)+' · ':'')+'P'+refs.join(', P'),title=label+' · '+(at.label||at.work),size=fmt(at.length)+' × '+fmt(at.width)+' cm';
 const font=Math.min(fontSize,ph/4.6,pw/(size.length*.63)),full=font>=9;
 const compact=split?'T'+(slot+1):'P'+refs[0]+(refs.length>1?'+':'');
 const cap=full?pw/font:pw/10,caption=refs.length===1&&cap>title.length*.73?title:cap>label.length*.72?label:compact;
 const show=full||ph>32&&pw>compact.length*8+6;
 const arrowSize=Math.min(19,pw*.72,ph*(full?.24:show?.32:.68));
 const ay=cy+(full?font*1.32:show?ph*.20:0);
 svg+='<g><title>'+esc(title+' · Platte '+size+' · '+(p.rotated?'90°':'0°'))+'</title>';
 const captionLine=(t,y,n,b)=>text(cx,y,t,'text-anchor="middle" style="font-size:'+n+'px;font-weight:'+b+'"'+(t.length*n*.65>pw-5?' textLength="'+(pw-5)+'" lengthAdjust="spacingAndGlyphs"':''));
 if(show)svg+=captionLine(caption,cy-(full?font*.98:3),full?font:10,600);
 if(full)svg+=captionLine(size,cy+font*.22,font,400);
 svg+='<path class="direction-arrow" data-angle="'+(p.rotated?90:0)+'" transform="translate('+cx+' '+ay+') scale('+arrowSize/10+')" d="'+(p.rotated?'M-4 0H4M1 -3L4 0L1 3':'M0 -4V4M-3 1L0 4L3 1')+'" stroke="#143e54" fill="none" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></g>';
 }if(split){
   svg+=line(ox,oy,ox,oy+h)+line(ox+fw,oy,ox+fw,oy+h);
   if(!band.from)svg+=line(ox,oy,ox+fw,oy);
   if(band.to===row.height)svg+=line(ox,oy+h,ox+fw,oy+h);
 }else svg+=rect(ox,oy,fw,h,'none','#192327');if(free>0)svg+=text(ox+fw+7,oy+16,fmt(free)+' cm',`style="font-size:${Math.min(fontSize,100/fmt(free).length,18)}px"`);if(reserve>0){const ry=oy+h+gap;if(gap)svg+=line(ox,oy+h+gap/2,ox+fw,oy+h+gap/2,'3 4');svg+=rect(ox,ry,fw,rh,'#ddf0d7','#192327');svg+=text(ox+fw/2,ry+(rh<fontSize+7?rh+fontSize:rh/2),fmt(reserve)+' cm Reserve · 1×','text-anchor="middle" dominant-baseline="middle"');}return `<svg xmlns="http://www.w3.org/2000/svg" style="min-height:${Math.min(600,vh*11/fontSize)}px" viewBox="0 0 ${vw} ${vh}" role="img" aria-label="Maßstäblicher Zuschnitt: ${esc(g.fabric.name)}, ${page.repetitions} Ausführungen zu je ${fmt(row.height)} cm, ${fmt(g.q.reserve)} cm einmalige Endreserve."><title>Maßstäblicher Zuschnitt</title>${svg}</svg>`;}
// A successful write acknowledges exactly the submitted snapshot.
let headerEdit=0,positionEdit=0;
document.addEventListener('input',event=>{
  if(event.target.matches('[data-header]'))headerEdit++;
  if(event.target.matches('[data-p],[data-keep],[data-area-entry]'))positionEdit++;
},true);
class StillEditing extends Error {}
async function persist(synchronize=true){
  if(synchronize)syncHeader();
  const header=headerEdit,position=positionEdit,sent=clone(S.order);
  sent.keep_fields=[...new Set(sent.keep_fields)];
  const lock=S.view==='rooms'?$('maincontent'):null;
  if(lock)lock.inert=true;
  let saved;
  try{saved=await api('/api/order',sent);}
  finally{if(lock)lock.inert=false;}
  const lateKeep=position!==positionEdit&&JSON.stringify(S.order.keep_fields)!==JSON.stringify(sent.keep_fields)
    ?S.order.keep_fields:null;
  S.order=saved;
  if(S.view==='rooms')Rooms.forgetSteps();
  const index=S.orders.findIndex(o=>o.id===saved.id),short={...saved,steps:saved.items.length};
  if(index>=0)S.orders[index]=short;else S.orders.unshift(short);
  S.orderDirty=!!lateKeep||header!==headerEdit;
  if(lateKeep)S.order={...saved,keep_fields:lateKeep};
  if(header!==headerEdit){
    syncHeader();
    $('footer').textContent=footerText();
    throw new StillEditing();
  }
  return saved;
}
function protectForm(){if(S.areaEntryDirty){toast('Arbeitsbereich anlegen oder die Bereichseingabe verwerfen.',true);return false;}if(document.querySelector('[data-unsaved="true"]')){toast('Geänderte Menge bitte zuerst speichern oder das Rabattfeld verlassen.',true);return false;}if(S.formDirty){toast('Die Position hat ungespeicherte Angaben. Bitte mit „Neue Position“ oder „Übernehmen“ speichern oder verwerfen.',true);return false;}return true;}

async function navigate(view){if(!protectForm())return;S.calcReturn=null;if(view==='measure'&&S.view==='order'){await persist();S.view='measure';render();return;}if(S.orderDirty&&S.order?.id)await persist();if(!protectForm())return;if(S.view==='rooms')Rooms.forgetSteps();if(view==='calc')previewChoices.clear();const returning=view==='calc'&&S.planReturn===S.order.id;if(!['cut','plates'].includes(view))S.planReturn=null;S.view=view;if(view==='cut'){S.cutKey=null;S.cutDetail=false;S.page=0;previewChoices.clear();}render();if(!returning)window.scrollTo(0,0);}
function demoSettings(){
  return {...clone(S.defaults),fabrics:[{id:'test160',name:'Teststoff 160 cm',width:160,mode:'new',patterned:false,rapport_kett:0,rapport_schuss:0,price_lfm:null,source:'Synthetischer Testartikel'}]};
}
function newOrder(demoMode=false){S.calcExpanded=new Set();S.calcPlace=null;S.planReturn=null;S.order={...(demoMode?{}:{catalog_versions:clone(S.sources.versions),pricing:'4.0',section2:true}),id:null,revision:0,customer_id:'',title:'',default_category:'Polsterungen',category:'',billing:'FA',customer_no:'',order_no:'',quote_no:'',remark:'',items:[],settings:demoMode?demoSettings():clone(S.defaults),fabric_overrides:{},keep_fields:['allow_rotation','area_id','fabric.width','fabric.available_length'],work_areas:[],processing_status:'open',delivery:'pending',cut_choices:{}};S.activeArea=null;S.areaEntryDirty=false;S.draft=null;S.edit=null;S.formDirty=false;S.orderDirty=false;S.view='order';render();}

async function take(){await saveCurrentPosition();S.draft=null;S.edit=null;S.formDirty=false;S.view=S.calcReturn===S.order.id?'calc':'summary';S.calcReturn=null;render();if(S.view!=='calc')window.scrollTo(0,0);toast('Position gespeichert. Positionserfassung beendet; der Angebotsstatus bleibt unverändert.');}

function customerDialog(mode='new',customerId=null){
  syncHeader();syncDraft();
  const editing=mode==='edit', selected=editing?S.customers.find(c=>c.id===(customerId||S.order?.customer_id)):null;
  S.customerEditing=selected?.id||null;S.customerFormDirty=false;
  if(editing&&!selected){
    $('customerDialog').innerHTML=`<div class="dialoghead"><h2 id="customerTitle">Kunde bearbeiten</h2><button data-action="close-dialog" data-dialog="customerDialog">Schließen</button></div><div class="dialogbody"><label for="customerEditSearch">Kunden suchen<input type="search" id="customerEditSearch" placeholder="Name oder Kundennummer"></label><label for="customerPicker">Kunde auswählen</label><select id="customerPicker"><option value="">Bitte auswählen</option>${S.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div><div class="dialogfooter"><button data-action="customer-load">Kunde laden</button></div>`;
  }else{
    const customer=selected||{};
    const legacy=editing&&!customer.last_name&&!customer.company;
    const names=[['first_name','Vorname'],['last_name','Nachname'],['company','Firma']];
    $('customerDialog').innerHTML=`<div class="dialoghead"><h2 id="customerTitle">${editing?'Kunde bearbeiten':'Neuer Kunde'}</h2><button class="quiet small" data-action="close-dialog" data-dialog="customerDialog">Schließen</button></div><form id="customerForm"><div class="dialogbody">
      ${legacy?`<p class="notice">Bisheriger Name · <b>${esc(customer.name)}</b><br>Ohne Namenseingabe bleibt er unverändert. Bei manueller Zuordnung ersetzen die neuen Angaben den bisherigen Namen im Kundenstamm.</p>`:''}
      <p class="smalltext">Nachname oder Firma erforderlich. Vorname ist freiwillig.</p>
      <div class="grid two">
        <label>Titel<input name="title" value="${esc(customer.title??'')}"></label>
        <div><label class="checkline"><input type="checkbox" name="formal" ${!editing||customer.formal===true?'checked':''}> Formal</label>
        ${editing&&customer.formal==null?'<small id="oldFormal">Im Altbestand nicht festgelegt</small>':''}</div>
        ${[...names,['number','Kundennummer'],['address','Adresse'],['phone','Telefon'],['email','E-Mail']].map(([key,label])=>`<label>${label}<input name="${key}" value="${esc(customer[key]||'')}" ${key==='email'?'type="email"':''}></label>`).join('')}</div>${editing?'<div class="notice info">Änderungen gelten für die Kundenstammdaten und neue Angebote. Bereits gespeicherte Angebote behalten ihre bisherigen Kundendaten.</div>':''}<div id="customerError" class="notice error" hidden></div></div><div class="dialogfooter"><button type="submit" class="primary">${editing?'Kundendaten speichern':'Kunden anlegen'}</button></div></form>`;
    const formal=$('customerForm').elements.formal;
    formal.indeterminate=editing&&customer.formal==null;
    formal.onchange=()=>{$('oldFormal')?.remove();};
    $('customerForm').addEventListener('submit',e=>{
      e.preventDefault();run(async()=>{try{
        const raw=Object.fromEntries(new FormData(e.target));
        e.target.inert=true;
        raw.title=raw.title.trim();
        if(editing&&customer.title===undefined&&!raw.title)delete raw.title;
        if(formal.indeterminate)delete raw.formal;else raw.formal=formal.checked;
        for(const [key] of names)raw[key]=raw[key].trim();
        if(legacy&&!names.some(([key])=>raw[key])){
          raw.name=customer.name;
          for(const [key] of names)delete raw[key];
        }else{
          must(raw.last_name||raw.company,'Bitte Nachname oder Firma eingeben.');
          raw.name=customerName(raw);
        }
        const result=await api(editing?'/api/customer/update':'/api/customer',editing?{...raw,id:customer.id,revision:customer.revision}:raw,customer);
        if(editing)S.customers=S.customers.map(c=>c.id===result.id?result:c);else S.customers.push(result);
        if(!editing&&S.order&&!S.order.id){S.order.customer_id=result.id;S.order.customer_no=result.number;S.orderDirty=true;}
        S.customerFormDirty=false;$('customerDialog').close();render();toast(editing?'Kundenstammdaten gespeichert. Bestehende Angebotsdaten bleiben erhalten.':'Kunde angelegt.');
      }catch(error){e.target.inert=false;$('customerError').textContent=error.message;$('customerError').hidden=false;}});
    });
  }
  if(!$('customerDialog').open)$('customerDialog').showModal();
}
function settingsDialog(){syncDraft();syncHeader();const settings=clone(S.order?S.order.settings:S.defaults);S.settingsDraft=settings;S.settingsFormDirty=false;$('settingsDialog').innerHTML=`<div class="dialoghead"><div><h2 id="settingsTitle">Einstellungen</h2><div class="smalltext muted">${S.order?'Werte dieses Angebots':'Standardwerte für neue Angebote'}</div></div><button class="quiet small" data-action="close-dialog" data-dialog="settingsDialog">Schließen</button></div><div class="dialogbody"><button type="button" data-action="edit-mail">E-Mail bearbeiten</button>${backupControls()}<p>Arbeitswerte werden aus der Arbeitsquelle übernommen. Der Vliesverschnitt bleibt manuell einstellbar.</p><div class="grid three">${[['vlies_waste','Vliesverschnitt (%)'],['variant_limit','Angezeigte Zuschnittvarianten (1–10)']].map(([key,label])=>`<label>${label}<input data-setting="${key}" inputmode="decimal" value="${esc(settings[key])}"></label>`).join('')}</div>${importBox()}${S.order?'<label class="checkline"><input type="checkbox" id="saveDefaults">Zusätzlich als Standard für neue Angebote speichern</label>':''}<div id="settingsError" class="notice error" hidden></div></div><div class="dialogfooter"><button data-action="settings-save" class="primary">Einstellungen speichern</button></div>`;$('settingsDialog').showModal();}
async function saveSettings(){try{must(!document.querySelector('[data-unsaved="true"]'),'Geänderte Menge zuerst speichern oder verwerfen.');const s=clone(S.settingsDraft);document.querySelectorAll('[data-setting]').forEach(el=>{if(!el.value.trim())throw new Error('Bitte beide Einstellungswerte eingeben.');s[el.dataset.setting]=Freiraum.n(el.value);});document.querySelectorAll('[data-pauschale]').forEach(el=>s.pauschalen[Number(el.dataset.pauschale)][el.dataset.key]=el.dataset.key==='value'?(el.value===''?null:Freiraum.n(el.value)):el.value);document.querySelectorAll('[data-fabric-setting]').forEach(el=>s.fabrics[Number(el.dataset.fabricSetting)][el.dataset.key]=el.type==='checkbox'?el.checked:el.dataset.key==='name'?el.value:el.value===''&&el.dataset.key==='price_lfm'?null:Freiraum.n(el.value));for(const p of s.pauschalen)if(p.value!==null&&!Number.isFinite(p.value))throw new Error('Ungültiger Zahlenwert bei den Pauschalen.');for(const f of s.fabrics)for(const key of ['width','price_lfm','rapport_kett','rapport_schuss'])if(f[key]!==null&&!Number.isFinite(f[key]))throw new Error('Ungültiger Zahlenwert bei den Stoffartikeln.');for(const key of ['fa','far','vlies_waste'])if(!Number.isFinite(s[key]))throw new Error('Bitte gültige Zahlen für Stundensätze und Vliesverschnitt eingeben.');if(!Number.isInteger(s.variant_limit)||s.variant_limit<1||s.variant_limit>10)throw new Error('Variantenanzahl: ganze Zahl von 1 bis 10 eingeben.');const old=S.order?clone(S.order.settings):null;if(S.order){S.order.settings=s;if(S.order.id){try{await persist();}catch(e){S.order.settings=old;throw e;}}else S.orderDirty=true;}if(!S.order||$('saveDefaults')?.checked)S.defaults=await api('/api/settings',s);S.settingsFormDirty=false;$('settingsDialog').close();render();toast('Einstellungen gespeichert. Vorhandene Materialpositionen behalten ihre Werte.');}catch(e){$('settingsError').textContent=e.message;$('settingsError').hidden=false;}}
async function demo(){let customer=S.customers.find(c=>c.name==='Musterkunde · Freiraum-Test');if(!customer){customer=await api('/api/customer',{name:'Musterkunde · Freiraum-Test',number:'TEST',address:'',phone:'',email:''});S.customers.push(customer);}newOrder(true);S.order.customer_id=customer.id;S.order.customer_no='TEST';const area={id:crypto.randomUUID(),name:'Referenzfall 160 cm',category:'Polsterungen',subcategory:'Sitzplatte glatt'};S.order.work_areas.push(area);S.activeArea=area.id;S.order.title='Testfall glatt · 2,88 / 3,00 lfm';S.order.order_no='TEST-1';S.order.remark='Synthetischer Testauftrag, keine echten Kundendaten.';for(const [i,label,length,width] of [[1,'Sitzbank',120,60],[2,'Sessel',60,45]]){const p=defaultDraft();Object.assign(p,{id:crypto.randomUUID(),area_id:S.activeArea,seq:i,label,length,width,foam_height:8,allowance:3,allow_rotation:false,quantity:2,labor_hours:null,foam_manual:null,plate_manual:null});p.fabric={...clone(articleList('fabric').find(f=>f.id==='test160')),width:160,rapport_kett:0,rapport_schuss:0,patterned:false,price_lfm:null,mode:'new',provided_ref:'',available_length:null};S.order.items.push(p);}const g=Freiraum.groupFabrics(S.order.items)[0];S.order.fabric_overrides[g.key]=3;await persist(false);S.view='cut';S.page=0;render();toast('Testauftrag mit 160 cm breitem Teststoff gespeichert.');}
async function clickAction(action,el){if(await r4Action(action,el))return;switch(action){case'nav':return navigate(el.dataset.view);case'new':if(protectForm()){if(S.orderDirty&&S.order?.id)await persist();newOrder();}break;case'customer':customerDialog();break;case'customer-edit':await bootstrap();customerDialog('edit');break;case'customer-load':if(S.customerFormDirty&&!confirm('Ungespeicherte Kundeneingaben verwerfen?'))return;if(!$('customerPicker').value)throw new Error('Bitte einen Kunden auswählen.');await bootstrap();customerDialog('edit',$('customerPicker').value);break;case'new-position':await prepareNewPosition();break;case'open':if(!protectForm())return;if(S.orderDirty&&S.order?.id)await persist();S.calcReturn=null;S.order=await api('/api/order/'+el.dataset.id);Rooms.select(S.order.rooms?.[0]);await loadOrderBooks(S.order);previewChoices.clear();S.calcExpanded=new Set();S.calcPlace=null;S.planReturn=null;S.view='order';S.orderDirty=false;S.formDirty=false;S.draft=null;S.edit=null;S.activeArea=null;render();break;case'save':case'save-open':if(!protectForm())return;await persist();toast('Angebot gespeichert.');if(action==='save-open')S.view=S.order.default_category==='Bodenbelag'?'rooms':'measure';render();break;case'take':await take();break;case'edit':if(!protectForm())return;if(S.view==='order'&&S.orderDirty)await persist();S.calcReturn=S.view==='calc'?S.order.id:null;S.draft=clone(S.order.items.find(p=>p.id===el.dataset.id));S.edit=S.draft.id;S.view='measure';S.formDirty=false;render();window.scrollTo(0,0);break;case'cancel-edit':S.areaEntryDirty=false;S.draft=S.edit?clone(S.order.items.find(p=>p.id===S.edit)):carriedDraft(S.order.items.at(-1));S.formDirty=false;render();break;case'amount':{const pending=pendingAmounts(el.dataset.index);const groups=plans();const g=groups[Number(el.dataset.index)];const val=$('manual_'+el.dataset.index).value.trim();if(g.fabric.mode==='provided')return saveRoll(g,$('manual_'+el.dataset.index));
 if(!g.chosen||g.plan.canonical!==g.chosen.canonical)throw new Error('Zuerst die gewünschte Variante speichern.');
 if(!val||!Freiraum.quantities(g,g.chosen,val).valid)throw new Error('Die Bestellung muss den gespeicherten Schnittbedarf decken.');const old=clone(S.order.fabric_overrides);if(val==='')delete S.order.fabric_overrides[g.key];else S.order.fabric_overrides[g.key]=Freiraum.n(val);try{await persist();}catch(e){S.order.fabric_overrides=old;throw e;}S.amountKey=null;render();restoreAmounts(pending);toast('Verwendete Menge gespeichert.');break;}case'page':moveCut(Number(el.dataset.delta));break;case'demo':if(!protectForm())return;if(S.orderDirty&&S.order?.id)await persist();await demo();break;case'close-dialog':if(el.dataset.dialog==='settingsDialog'&&S.settingsFormDirty&&!confirm('Ungespeicherte Einstellungen verwerfen?'))return;S.settingsFormDirty=false;if(el.dataset.dialog==='customerDialog'&&S.customerFormDirty&&!confirm('Ungespeicherte Kundeneingaben verwerfen?'))return;S.customerFormDirty=false;$(el.dataset.dialog).close();break;case'settings-save':await saveSettings();break;}}
function updatePositionControls(){for(const el of document.querySelectorAll('.searchpair'))el.classList.toggle('retained',!!el.querySelector('[data-keep]:checked'));if(S.view!=='measure')return;document.querySelectorAll('[data-action="take"]').forEach(b=>b.disabled=false);document.querySelectorAll('[data-action="cancel-edit"]').forEach(b=>b.disabled=!S.formDirty&&!S.areaEntryDirty);document.querySelectorAll('[data-keep]').forEach(el=>el.closest('.field')?.classList.toggle('is-retained',el.checked));const status=document.querySelector('.measuretitle .muted');if(status)status.textContent=S.edit?'Position '+S.draft.seq+' · '+(S.formDirty?'ungespeicherte Änderungen':'gespeichert'):'Neue Position · noch nicht gespeichert';}

async function prepareNewPosition(){
  if(S.areaEntryDirty)throw new Error('Den neuen Arbeitsbereich bitte zuerst anlegen oder verwerfen.');
  await saveCurrentPosition();const previous=S.order.items.find(p=>p.id===S.edit);S.activeArea=previous?.area_id||S.activeArea;
  S.calcReturn=null;S.draft=carriedDraft(previous);S.draft.area_id=(S.order.keep_fields.includes('area_id')&&S.activeArea)||'@polster';S.edit=null;S.formDirty=false;S.view='measure';render();$('p_length')?.focus();toast('Position gespeichert. Die nächste Position ist vorbereitet.');
}

const planCache=new Map(),previewChoices=new Map();
let searchWorker=null;
function startSearch(key,group){
  try{if(!searchWorker){searchWorker=new Worker('./worker.js');searchWorker.onmessage=e=>{const {key,result,error}=e.data;
    planCache.set(key,error?{status:'error',variants:[],message:'Zuschnittsuche fehlgeschlagen: '+error}:result);
    if(['calc','cut'].includes(S.view)&&!isDiscount(document.activeElement)&&!document.querySelector('[data-unsaved="true"]'))render();};searchWorker.onerror=()=>{for(const [k,v]of planCache)if(v.status==='pending')planCache.set(k,{status:'error',variants:[],message:'Zuschnittsuche konnte nicht gestartet werden. Bitte Anwendung neu starten.'});searchWorker.terminate();searchWorker=null;if(['calc','cut'].includes(S.view)&&!isDiscount(document.activeElement)&&!document.querySelector('[data-unsaved=true]'))render();};}searchWorker.postMessage({key,group});}
  catch(error){planCache.set(key,{status:'error',variants:[],message:'Hintergrundsuche nicht verfügbar: '+error.message});}
}
function offerRows(list){return list.length?`<div class="tablewrap"><table><thead><tr><th>Kunde / Angebot</th><th>Arbeitsbereiche</th><th>Angebotsnummer</th><th>Bearbeitung</th><th>Aufmaß / gespeichert</th><th></th></tr></thead><tbody>${list.map(o=>`<tr><td><a href="#angebot" data-action="open" data-id="${o.id}">${esc(o.customer.name)}</a><br><a href="#angebot" data-action="open" data-id="${o.id}">${esc(o.title)}</a></td><td>${o.work_areas?.length?esc(o.work_areas.map(a=>a.name+' · '+a.category).join(', ')):o.category?'Altbestand: '+esc(o.category):'Noch keine Bereiche'}</td><td>${esc(o.quote_no||'—')}</td><td>${processingLabel(o)}<br><small>${deliveryLabel(o)}</small></td><td>${o.steps} Positionen${Rooms.hasFloor(o)?' · '+(o.rooms?.length||0)+' Räume':''}<br><small>${date(o.updated)}</small></td><td>${binButton('order',o.id,o.title)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Keine passenden Angebote. Lege ein neues Angebot an oder ändere den Filter.</div>';}
function filterOffers(){const query=($('offerSearch')?.value||'').toLocaleLowerCase('de');S.offerQuery=query;S.offerFilter=$('offerFilter')?.value||'all';const list=S.orders.filter(o=>!S.offerFilter||S.offerFilter==='all'||o.processing_status===S.offerFilter).filter(o=>[o.customer.name,o.title,o.quote_no,processingLabel(o)].join(' ').toLocaleLowerCase('de').includes(query));$('offerRows').innerHTML=offerRows(list);document.querySelector('.homeview .panelhead span').textContent=list.length+' von '+S.orders.length;}
function areaLabel(id){const a=S.order.work_areas.find(a=>a.id===id);return a?(a.name===a.category?'':a.name+' · ')+a.category+(a.subcategory?' / '+a.subcategory:''):'Altposition · Arbeitsbereich noch nicht zugeordnet';}
async function saveCurrentPosition(){
  const editing=positionEdit;
  if(S.areaEntryDirty)throw new Error('Arbeitsbereich zuerst anlegen oder verwerfen.');
  if(S.edit&&!S.formDirty){if(S.orderDirty)await persist();if(editing!==positionEdit)throw new StillEditing();return;}
  const p=readPosition();if(p.area_id==='@polster')p.area_id=categoryArea();const area=S.order.work_areas.find(a=>a.id===p.area_id);
  if(!area||area.category!=='Polsterungen'||area.subcategory!=='Sitzplatte glatt')throw new Error('Bitte einen Arbeitsbereich Polsterungen / Sitzplatte glatt auswählen oder anlegen.');
  p.id=S.edit||crypto.randomUUID();p.seq=S.edit?S.draft.seq:Math.max(0,...S.order.items.map(v=>v.seq))+1;
  const previous=clone(S.order),old=previous.items;
  if(p.fabric.mode==='provided'){
    const same=old.filter(x=>x.fabric.mode==='provided'&&(x.fabric.roll_id||x.fabric.id)===(p.fabric.roll_id||p.fabric.id));
    if(same.some(x=>x.fabric.available_length!==p.fabric.available_length))changeRollLength(S.order,same[0].fabric,p.fabric.available_length);
  }
  if(S.edit)S.order.items=S.order.items.map(v=>v.id===S.edit?p:v);else S.order.items.push(p);
  const intent=rotationIntents.get(S.draft);
  const peers=rotationPeers(p,S.order,p.id);
  if(intent&&intent.allow===p.allow_rotation&&intent.ids.length===peers.length&&peers.every(x=>intent.ids.includes(x.id))){
    for(const peer of peers){peer.allow_rotation=p.allow_rotation;peer.rotation_manual=true;}
  }
  const prior=old.find(x=>x.id===p.id);
  if(p.r1||Freiraum.secondNose(p)||prior&&Freiraum.secondNose(prior)||intent||prior&&(prior.foam_height!==p.foam_height||prior.allow_rotation!==p.allow_rotation))invalidateChangedCuts(previous,S.order);
  try{await persist();}catch(error){
    if(editing!==positionEdit)previous.keep_fields=S.order.keep_fields;
    S.order=previous;throw error;
  }
  if(editing!==positionEdit){
    S.edit=p.id;S.draft.id=p.id;S.draft.seq=p.seq;
    if(S.draft.area_id==='@polster')S.draft.area_id=p.area_id;
    S.formDirty=true;
    $('footer').textContent=footerText();
    throw new StillEditing();
  }
  S.draft=clone(S.order.items.find(v=>v.id===p.id));S.edit=p.id;S.formDirty=false;S.activeArea=p.area_id;
}
function pendingAmounts(except){
 return [...document.querySelectorAll('[data-override][data-unsaved=true]')].filter(el=>el.dataset.override!==except).map(el=>[el.id,el.value]);
}
function restoreAmounts(entries){for(const [id,value] of entries){const input=$(id);if(input){input.value=value;input.dataset.unsaved='true';}}}
function amountFields(g,index){
 const q=g.committed;
 const area=g.items.reduce((sum,p)=>{const c=Freiraum.cut(p);return sum+c.width*c.length*p.quantity/10000;},0);
 const total=q.valid?q.selected*g.fabric.width/10000:null;
 return `<div class="amountrow"><div class="derived">Schnittbedarf · gespeicherte Variante<br><b>${g.chosen?fmt(g.chosen.length/100,3)+' lfm':'Auswahl offen'}</b></div>${g.fabric.mode==='provided'?'Vorrat laut Position: '+fmt(g.fabric.available_length/100)+' lfm · '+fmt(g.fabric.width)+' cm breit':amountInput(g,index)}
<small role="status">${g.fabric.mode==='provided'?'Vorrat aus der Position':g.chosen&&q.manual&&q.valid?'Bestellung bestätigt':'Bestellung offen' }</small></div><p>${g.fabric.mode==='provided'?'Vorrat':q.manual?'Zuletzt gespeicherte Länge':'Vorschlag'} · ${fmt(q.selected===null?null:q.selected/100,3)} lfm</p>${q.shortage||q.exceeded?'<p class="notice error">Menge für den gespeicherten Zuschnitt ungültig. Bedarf und Vorrat prüfen.</p>':''}<p>Gesamtfläche ${square(total)} m² · Schnittfläche ${square(area)} m² · Verschnitt einschließlich Reserve ${square(total===null?null:total-area)} m²</p>`;
}
function miniPlan(variant,width,scale){
  // Use the very same section grouping as the details, but draw every occurrence.
  const numbers=new Map(),sections=planSections(variant,width);
  let i=0;
  sections.forEach((section,j)=>{
    if(section.consecutive){
      // Split plans group only consecutive identical rows.
      for(let n=0;n<section.repetitions;n++)numbers.set(variant.rows[i++],j+1);
    }else{
      for(const piece of section.originalPieces)numbers.set(piece,j+1);
      i+=section.repetitions;
    }
  });
  const w=width*scale,h=variant.length*scale;
  const shapes=variant.rows.map(row=>{
    const number=numbers.get(row)??numbers.get(row.pieces[0]);
    const pieces=row.pieces.map(piece=>{
      const p=piece.position;
      if(piece.strip)return `<rect x="${piece.x}" y="${piece.y}" width="${piece.width}" height="${piece.length}" fill="#f3cb86" stroke="#203b48"/>`;
      const [dx,dy,a,b]=cutLayers(piece).find(l=>l.key==='plate').rect;
      const arrow=piece.rotated?'M-6 0H6M2 -4L6 0L2 4':'M0 -6V6M-4 2L0 6L4 2';
      const factor=Math.min(1,Math.min(a,b)*scale/17)/scale;
      return `<g transform="translate(${piece.x} ${piece.y})">
        <rect class="mini-cut" width="${piece.width}" height="${piece.length}"/>
        <rect class="mini-plate" x="${dx}" y="${dy}" width="${a}" height="${b}"/>
        <path transform="translate(${piece.width/2} ${piece.length/2}) scale(${factor})" d="${arrow}"/>
      </g>`;
    }).join('');
    return `<g class="mini-row" data-section="${number}" transform="translate(0 ${row.y})">${pieces}</g>`;
  }).join('');
  return `<svg width="${w+84}" height="${h+40}" viewBox="-42 -34 ${w+84} ${h+40}" aria-hidden="true">
    <text x="${w/2}" y="-21" text-anchor="middle" font-size="13">${fmt(width)} cm</text>
    <path d="M0 -16v10M0 -11H${w}M${w} -16v10"/>
    <rect class="mini-roll" width="${w}" height="${h}"/>
    <g class="mini-layout" transform="scale(${scale})">${shapes}</g>
  </svg>`;
}
function variantControls(g,index,count){
  const r=g.result;
  const pager=count>1?`<div class="pager"><button data-action="page" data-delta="-1" ${index?'':'disabled'}>← Voriger Stoff</button>
    <span>Stoff ${index+1} von ${count}</span><button data-action="page" data-delta="1" ${index+1<count?'':'disabled'}>Nächster Stoff →</button></div>`:'';
  if(r.status!=='ok')return `<div class="overview-head"><h2>Variantenübersicht</h2>${platesButton}</div><p class="notice">${esc(r.message)}</p>${pager}`;
  const minimum=r.preferStraight?2:r.priority||1;
  const shown=r.variants.slice(0,Math.max(minimum,S.order.settings.variant_limit??3));
  if(g.chosen&&!shown.includes(g.chosen)){
    if((r.priority||r.preferStraight)&&shown.length===2)shown.push(g.chosen);
    else shown[shown.length-1]=g.chosen;
  }
  const view=v=>{
    const qty=g.fabric.mode==='provided'?g.fabric.available_length/100:v===g.chosen?S.order.fabric_overrides[g.key]:null;
    return Freiraum.quantities(g,v,qty);
  };
  const previews=shown.map(view);
  const scale=Math.min(112/g.fabric.width,460/Math.max(...shown.map((v,i)=>previews[i].layout?.length||v.length)));
  const cards=shown.map(v=>{
    const rank=r.variants.indexOf(v)+1,q=previews[shown.indexOf(v)];
    const current=g.plan.canonical===v.canonical;
    return `<button class="plan-card" data-action="variant-preview" data-index="${index}" data-id="${v.id}" aria-pressed="${current}">
      <span class="plan-label"><b>Variante ${rank}</b><b>${fmt(v.length/100,3)} lfm</b></span>
      <span class="plan-miniatures">${miniPlan(q.layout||v,g.fabric.width,scale)}</span>
      <span class="plan-info">${[esc(v.label||''),current?'Ausgewählt':'',v.id===g.chosen?.id?(g.confirmed?'bestätigt':'Bestätigung offen'):''].filter(Boolean).join(' · ')}</span>
    </button>`;
  }).join('');
  return `<section class="panel variant-overview">
    <div class="overview-head"><h2>Variantenübersicht</h2>${platesButton}<span>${shown.length} von ${r.found} gefundenen Varianten</span></div>
    ${r.orientationNote?`<p class="notice">${esc(r.orientationNote)}</p>`:''}
    ${g.stale?'<p class="notice">Die bisherige Wahl passt nicht mehr zum Aufmaß. Bitte neu wählen.</p>':''}
    <div class="plan-cards">${cards}</div>
    <div class="notice" id="stripError" ${g.q.stripError?'':'hidden'}>${esc(g.q.stripError)}</div>
    <div class="direct-order">
      <strong class="picked-plan">Variante ${r.variants.findIndex(v=>v.canonical===g.plan.canonical)+1} · ${fmt(g.plan.length/100,3)} lfm · ${!g.previewOnly&&g.confirmed?'bestätigt':'ausgewählt · Zuschnitt noch bestätigen'}</strong>
      ${g.fabric.mode==='provided'?`<span>Vorrat ${fmt(g.fabric.available_length/100,3)} lfm</span>
        <button class="primary" data-action="save-selection" data-index="${index}">Variante speichern</button>`:
       `<label>lfm Bestellung<input data-override="${index}" id="manual_${index}" inputmode="decimal" value="${esc((!g.previewOnly?S.order.fabric_overrides[g.key]:null)??g.plan.length/100)}"></label>
        <button class="primary" data-action="save-selection" data-index="${index}">Variante und Bestellung bestätigen</button>`}
    </div>
    <div class="overview-actions">
      ${g.chosen&&g.previewOnly?`<button data-action="variant-saved" data-index="${index}">${g.confirmed?'Bestätigte Variante':'Auswahl'} anzeigen</button>`:''}
      <button class="primary" data-action="variant-select" data-index="${index}">Weiter →</button>
    </div>
    <details><summary>Suchumfang</summary>${esc(r.message)} ${r.attempts} Suchläufe · ${r.operations} Suchschritte.</details>
    ${pager}</section>`;
}
function plateEstimate(p,records) {
 const side = Math.max(p.length,p.width);
 const limits = records.filter(r => r.sheet === 'Platten').sort((a,b)=>(a.limit??Infinity)-(b.limit??Infinity));
 const size = limits.find(r=>r.limit===null || side<=r.limit);
 const rateName = p.billing === 'FA' ? 'facharbeiter' : 'facharbeiter regie';
 const rate = records.find(r=>r.sheet==='Stundensätze' && r.name.toLocaleLowerCase('de')===rateName);
 if (!size || !rate) return null;
 return {size:size.name,hours:size.value,rate:rate.value,amount:p.quantity*size.value*rate.value};
}
function plateGroups(items){
 const groups=new Map();
 for(const p of items){
   const key=JSON.stringify([p.length,p.width,p.plate_thickness]);
   if(!groups.has(key)) groups.set(key,{length:p.length,width:p.width,thickness:p.plate_thickness,quantity:0,items:[]});
   const group=groups.get(key);
   group.quantity+=p.quantity;
   group.items.push(p);
 }
 return [...groups.values()];
}
function platesView(){
 const groups=plateGroups(S.order.items.filter(p=>p.plate_mode==='new'));
 const longest=Math.max(1,...groups.flatMap(p=>[p.length,p.width]));
 const cards=groups.map(g=>{
   const title=`${g.quantity} × ${fmt(g.length)} × ${fmt(g.width)} × ${fmt(g.thickness,6)} cm`;
   return `<section class="panel"><div class="panelhead"><h2>${title}</h2></div><div class="panelbody">
   <p>Plattenstärke <b>${fmt(g.thickness,6)} cm</b></p>
   <svg class="plate-image" viewBox="0 0 370 330" role="img" aria-label="${title} · Plattenstärke ${fmt(g.thickness,6)} cm">
   <g transform="translate(75 58)"><rect width="${g.length*240/longest}" height="${g.width*240/longest}" fill="#e9eef2" stroke="#294351"/>
   <g stroke="#294351" fill="none"><path d="M0 -24v12m0 -6h${g.length*240/longest}m0 -6v12"/><path d="M-24 0h12m-6 0v${g.width*240/longest}m-6 0h12"/></g>
   <text text-anchor="middle" x="${g.length*120/longest}" y="-28">${fmt(g.length)} cm</text><text text-anchor="middle" transform="translate(-29 ${g.width*120/longest}) rotate(-90)">${fmt(g.width)} cm</text></g></svg>
   </div></section>`;
 }).join('');
 return `<div class="titleline"><h1>Zuschnitte · Platten</h1><div class="actions"><button data-action="nav" data-view="summary">← Zusammenfassung</button>
 <button data-action="nav" data-view="cut">Stoffbahnen</button></div></div>${context()}
 <p>Legende · graue Fläche: Platte · Maßlinien: Länge und Breite in cm · gleicher Maßstab.</p><div class="plate-grid">${cards||'Keine neuen Platten für den Zuschnitt.'}</div>
 <button data-action="nav" data-view="cut">← Zurück</button>`;
}
function workVersion(order){
 return order.catalog_versions?.work || order.extra_work_version;
}
function services(version){
 return (bookCache.get(version)||[]).filter(r=>r.sheet==='Pauschalen'||r.sheet==='Zusätze');
}
function serviceCount(p){
 const x=p.position_services;
 return (x?x.indices.length+Object.keys(x.free||{}).length:0)+Number(!!p.keder);
}
function freeService(p,sheet){
 const key=sheet==='Pauschalen'?'time':'fixed',v=p.position_services?.free?.[key];
 return `<div class="free-service"><label>Freie Bezeichnung<input id="${key}Name" value="${esc(v?.name||'')}"></label>
   <label>${key==='time'?'Stunden':'Betrag (€)'}<input id="${key}Value" inputmode="decimal" value="${esc(v?.value||'')}"></label></div>`;
}
function positionExtrasDialog(){
 syncDraft();
 const draft=S.draft, existing=draft.position_services;
 const version=existing?.version||workVersion(S.order)||S.sources.versions.work;
 const rows=services(version);
 const dlg=$('positionServices');
 dlg.innerHTML=`<form><div class="dialoghead"><h2>Extras dieser Position</h2></div><div class="dialogbody">
 <p>${draft.r1?'Keder je Stück, übrige Extras einmal für diese Position.':'Jede Auswahl gilt einmal für diese Position.'} ${version?'Arbeitsquelle '+esc(version.slice(5,17))+'.':'Angaben offen · Arbeitsquelle fehlt.'}</p>
 ${['Pauschalen','Zusätze'].map(sheet=>`<fieldset><legend>${sheet==='Pauschalen'?'Zusätze':'Pauschalen'}</legend>${rows.map((row,i)=>row.sheet!==sheet||draft.r1&&reservedLabor(row)?'':`<label class="service-choice"><input type="checkbox" value="${i}" ${existing?.indices.includes(i)?'checked':''}>
 ${esc(row.name)} · ${fmt(row.value)} ${sheet==='Pauschalen'?'h':'€'}</label>`).join('')}${draft.r1&&sheet==='Pauschalen'?`<label class="service-choice"><input type="checkbox" id="keder" ${draft.keder?'checked':''}>Keder · je Stück</label>`:''}${freeService(draft,sheet)}</fieldset>`).join('')}</div><div class="dialogfooter"><button type="button" id="cancelServices" >Abbrechen</button><button class="primary" ${!version?'disabled':''}>Auswahl übernehmen</button></div></form>`;
 dlg.querySelector('form').onsubmit=e=>{
   e.preventDefault();
   const indices=[...dlg.querySelectorAll('input:checked:not(#keder)')].map(el=>Number(el.value));
   const free={};
   for(const key of ['time','fixed']){
     const label=$(key+'Name'),field=$(key+'Value'),name=label.value.trim(),value=field.value.trim();
     if(!name&&!value)continue;
     const fail=(el,msg)=>{el.setCustomValidity(msg);el.reportValidity();el.setCustomValidity('');};
     if(!name)return fail(label,'Bezeichnung fehlt.');
     if(!validExtra(value))return fail(field,'Gültigen Wert ab null eingeben.');
     if(key==='time'&&!decimal(sourceRate(bookCache.get(version)||[],draft.billing)))return fail(field,'Stundensatz fehlt.');
     free[key]={name,value};
   }
   const hasFree=Object.keys(free).length;
   const next=indices.length||hasFree?{version,indices,...(hasFree?{free}:{})}:undefined;
   if(JSON.stringify(next)!==JSON.stringify(existing)||!!draft.keder!==!!$('keder')?.checked){
     if(draft.r1)draft.keder=!!$('keder')?.checked;
     if(next)draft.position_services=next;else delete draft.position_services;
     S.formDirty=true;
   }
   dlg.close();render();
 };
 $('cancelServices').onclick=()=>dlg.close();
 dlg.showModal();
}
async function attachWork(){
 if(!protectForm())return;
 const id=S.sources.versions.work;
 if(!id||workVersion(S.order))return;
 if(!confirm('Diesen Arbeitsquellenstand für Plattenarbeit und neue Auftragsextras im Angebot speichern? Bisherige manuelle Extras bleiben separat erhalten.'))return;
 S.order.extra_work_version=id;
 try{await persist(false);}catch(e){delete S.order.extra_work_version;throw e;}
 render();
}
async function loadOrderBooks(order){
 await loadBooks({...order.catalog_versions,supplement:order.extra_work_version});
 await loadBooks([...new Set(order.items.map(p=>p.position_services?.version).filter(Boolean))]);
}
async function r4Action(action,el){
 if(action==='more-noses'){
   syncDraft();const collapse=expandedNoses(S.draft);noseExpansion.set(S.draft,!collapse);
   if(collapse){
     const keys=['nose_length2_cm','nose_width2_cm'];
     for(const k of keys)delete S.draft[k];
     S.order.keep_fields=S.order.keep_fields.filter(k=>!keys.includes(k));S.orderDirty=S.formDirty=true;
   }
   // Keep the material inputs in the DOM, including uncommitted changes.
   const card=document.querySelector('.nose-card');
   const tmp=document.createElement('template');tmp.innerHTML=shapeFields(S.draft);
   card.replaceWith(tmp.content.querySelector('.nose-card'));
   updatePreview();updatePositionControls();
   document.querySelector('.more-noses')?.focus({preventScroll:true});return true;
 }
 if(action==='edit-mail'){await editMailTemplates();return true;}
 if(action==='fold-section'){
   const body=$(el.getAttribute('aria-controls'));
   body.hidden=!body.hidden;el.setAttribute('aria-expanded',String(!body.hidden));return true;
 }
 if(action==='enter-position'||action==='enter-room'){
   if(!protectForm())return true;
   if(!S.order.id||S.orderDirty)await persist();
   S.calcReturn=null;S.draft=null;S.edit=null;S.activeArea=null;
   if(action==='enter-position'){
     S.draft=carriedDraft(S.order.items.at(-1));S.draft.area_id||='@polster';
     S.view='measure';
   }else{Rooms.select(S.order.rooms?.[0]);S.view='rooms';}
   render();window.scrollTo(0,0);return true;
 }
 if(['add-position','add-room'].includes(action)){
   if(!protectForm())return true;
   if(!S.order.id||S.orderDirty)await persist();
   S.calcReturn=null;
   if(action.endsWith('room')){
     S.view='rooms';
     Rooms.add();
   }else{
     S.draft=carriedDraft(S.order.items.at(-1));S.draft.area_id||='@polster';
     S.edit=null;S.activeArea=S.draft.area_id;
     S.view='measure';render();window.scrollTo(0,0);
   }
   return true;
 }
 if(action==='open-room'){
   if(!protectForm())return true;
   if(S.orderDirty)await persist();
   const room=S.order.rooms?.find(r=>r.id===el.dataset.id);
   must(room,'Raum nicht gefunden.');
   Rooms.select(room);await navigate('rooms');return true;
 }
 if(action==='delivery'||action==='import-job'){
   if(!protectForm())return true;
   if(S.orderDirty&&S.order?.id)await persist();
   if(action==='delivery')openDelivery();else await importJob();
   return true;
 }
 if(await extraAction(action,el))return true;switch(action){
 case 'area-add':{if(!protectFormExceptArea())return;const name=$('areaName').value.trim();if(!name)throw new Error('Bereichsname fehlt.');const category=$('areaCategory').value;const area={id:crypto.randomUUID(),name,category,subcategory:category==='Polsterungen'?'Sitzplatte glatt':''};const old=clone(S.order.work_areas);S.order.work_areas.push(area);try{await persist();}catch(error){S.order.work_areas=old;throw error;}S.activeArea=area.id;S.areaEntryDirty=false;S.draft=carriedDraft(S.order.items.at(-1));S.draft.area_id=area.id;S.edit=null;S.formDirty=false;render();toast('Arbeitsbereich gespeichert.');break;}
 case 'area-discard':S.areaEntryDirty=false;render();break;
 case 'catalog-refresh':{syncDraft();const f=articleList('fabric').find(f=>f.id===S.draft.fabric.id);if(!f)throw new Error('Artikel ist in diesem Angebot nicht vorhanden.');S.draft.fabric={...snapshot(f),mode:'new',provided_ref:'',available_length:null};rotationDefault(S.draft);S.formDirty=true;render();break;}
 case 'photos':await openPhotos();break;
 case 'save-selection':{
   const index=Number(el.dataset.index),g=plans()[index];
   must(g?.plan.status==='ok','Bitte eine gültige Variante wählen.');
   const stock=g.fabric.mode==='provided';
   const raw=stock?null:$('manual_'+index).value.trim();
   if(!stock)must(raw,'Bitte Bestelllänge eingeben.');
   await commitVariant(g,raw);
   previewChoices.delete(g.input);
   render();
   toast(stock?'Variante gespeichert.':'Variante und Bestellung gespeichert.');
   break;
 }
 case 'reset-order-length':{
   const field=$('manual_'+el.dataset.index);
   field.value=field.defaultValue;
   field.dispatchEvent(new Event('input',{bubbles:true}));
   break;
 }
 case 'cut-back':
   if(!protectForm())return true;
   S.cutDetail=false;
   render();
   break;
 case 'variant-saved':
 case 'variant-preview':
 case 'variant-select':
 case 'variant-view':{
   if(!protectForm())return true;
   const g=plans()[Number(el.dataset.index)];
   if(!g)return true;
   S.view='cut';
   S.cutKey=g.key;
   S.page=0;
   S.cutDetail=false;
   if(action==='variant-view'){S.amountKey=null;previewChoices.delete(g.input);}
   if(action==='variant-preview')previewChoices.set(g.input,el.dataset.id);
   if(action==='variant-saved')previewChoices.delete(g.input);
   if(action==='variant-select'){
     if(g.plan.status!=='ok')throw Error('Keine gültige Variante verfügbar.');
     if(g.q.stripError)throw Error(g.q.stripError);
     if(g.chosen?.canonical!==g.plan.canonical){
       await commitVariant(g,null);
     }
     previewChoices.delete(g.input);
     S.cutDetail=true;
   }
   render();
   if(action==='variant-select'||action==='variant-view')window.scrollTo(0,0);
   break;
 }
 case 'demo180':await demo180();break;
 default:return false;
 }return true;}
function protectFormExceptArea(){const was=S.areaEntryDirty;S.areaEntryDirty=false;const ok=protectForm();S.areaEntryDirty=was;return ok;}
async function demo180(){if(!protectForm())return;if(S.orderDirty&&S.order?.id)await persist();let customer=S.customers.find(c=>c.name==='Musterkunde · Freiraum-Test');if(!customer){customer=await api('/api/customer',{name:'Musterkunde · Freiraum-Test',number:'TEST',address:'',phone:'',email:''});S.customers.push(customer);}newOrder(true);S.order.customer_id=customer.id;S.order.title='Testfall 180 cm · 2,80 lfm';S.order.quote_no='TEST-180';const area={id:crypto.randomUUID(),category:'Polsterungen',subcategory:'Sitzplatte glatt',name:'Zuschnittprüfung 180 cm'};S.order.work_areas.push(area);S.activeArea=area.id;for(const [i,label,length,width,quantity]of[[1,'Groß',140,80,3],[2,'Quadrat',76,76,1],[3,'Klein',61,76,1]]){const p=defaultDraft();Object.assign(p,{id:crypto.randomUUID(),area_id:S.activeArea,seq:i,label,length:length-2,width:width-2,quantity,plate_thickness:0,foam_height:0,allowance:1,plate_mode:'existing',foam_mode:'existing',foam_article:'',allow_rotation:true,labor_hours:null,foam_manual:null,plate_manual:null});p.fabric={...p.fabric,...snapshot(articleList('fabric')[0]),width:180,name:'Teststoff 180 cm'};S.order.items.push(p);}await persist(false);S.view='calc';S.page=0;render();toast('Synthetischer 180-cm-Testfall gespeichert.');}

document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el?.tagName==='A')e.preventDefault();if(el&&!el.disabled)run(()=>clickAction(el.dataset.action,el));});
document.addEventListener('input',e=>{if(e.target.matches('[data-setting]'))S.settingsFormDirty=true;if(e.target.id==='clients'){S.clientQuery=e.target.value;$('clientRows').innerHTML=clientRows();if(S.clientQuery)$('clientRows').parentElement.open=true;return;}if(e.target.id==='offerSearch'){filterOffers();return;}if(e.target.matches('[data-area-entry]'))S.areaEntryDirty=true;if(e.target.id==='customerEditSearch'){const q=e.target.value.toLocaleLowerCase('de');$('customerPicker').innerHTML='<option value="">Bitte auswählen</option>'+S.customers.filter(c=>[c.name,c.number].join(' ').toLocaleLowerCase('de').includes(q)).map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');}if(e.target.closest('#customerForm')&&e.target.hasAttribute('name'))S.customerFormDirty=true;if(e.target.id==='customerSearch'){const selected=S.order.customer_id;const query=e.target.value.toLocaleLowerCase('de');const options=S.customers.filter(c=>c.id===selected||[c.name,c.number].join(' ').toLocaleLowerCase('de').includes(query));const selector=document.querySelector('[data-header="customer_id"]');selector.innerHTML='<option value="">Bitte auswählen</option>'+options.map(c=>`<option value="${esc(c.id)}" ${c.id===selected?'selected':''}>${esc(c.name)}</option>`).join('');}if(e.target.matches('[data-p]')){syncDraft();S.formDirty=true;updatePreview();updatePositionControls();}if(e.target.matches('[data-header]')){syncHeader();S.orderDirty=true;}if(e.target.matches('[data-override]')){const input=e.target;const prev=input.defaultValue;const changed=input.value.trim()!==prev.trim()&&(input.value.trim()===''||prev.trim()===''||Freiraum.n(input.value)!==Freiraum.n(prev));if(changed)input.dataset.unsaved='true';else delete input.dataset.unsaved;let reset=input._reset?.isConnected?input._reset:null;
 if($('stripError')){
   const group=plans()[Number(input.dataset.override)];
   if(group?.plan.status==='ok'){
     const v=Freiraum.n(input.value),ok=v>=.001&&v<=1000;
     const test=ok?Freiraum.quantities(group,group.plan,v):group.q;
     const label=document.querySelector('.picked-plan');
     label.dataset.saved??=label.textContent;
     label.textContent=changed?label.dataset.saved.split(' · ').slice(0,2).join(' · ')+' · Eingabe noch bestätigen':label.dataset.saved;
     const info=document.querySelector('.plan-card[aria-pressed=true] .plan-info');
     if(info){
       info.dataset.saved??=info.textContent;
       info.textContent=changed?info.dataset.saved.replace(' · bestätigt',' · Bestellung geändert'):info.dataset.saved;
     }
     $('stripError').hidden=!test.stripError;
     $('stripError').textContent=test.stripError||'';
   }
 }
 if(changed&&!reset){
   reset=document.createElement('button');reset.type='button';reset.dataset.action='reset-order-length';
   reset.dataset.index=input.dataset.override;reset.textContent='Eingabe verwerfen';
   input.parentNode.after(reset);input._reset=reset;
 }
 if(!changed)input._reset?.remove();
 const status=input.closest('.amountrow')?.querySelector('[role=status]');if(status)status.textContent=changed?'Änderung ungespeichert':prev?'Länge gespeichert':'Noch keine manuelle Länge';}});
document.addEventListener('change',e=>{const el=e.target;if(el.dataset.header==='processing_status'){if(['complete','completed'].includes(el.value))S.order.delivery='complete';else if(el.value==='open')S.order.delivery='pending';S.orderDirty=true;}if(el.matches('[data-setting]'))S.settingsFormDirty=true;if(el.matches('[data-header="default_category"]')){syncHeader();S.orderDirty=true;render();return;}if(el.id==='offerFilter'){filterOffers();return;}if(el.id==='areaCategory')S.areaEntryDirty=true;if(el.dataset.p==='area_id'){const a=S.order.work_areas.find(a=>a.id===el.value);if(a&&a.category!=='Polsterungen'&&(S.formDirty||S.edit)){el.value=S.draft.area_id||'';toast('Die aktuelle Position zuerst speichern oder verwerfen. Ein anderer Bereich darf ihre Angaben nicht verdecken.',true);return;}syncDraft();S.activeArea=el.value||null;if(S.edit||a?.category==='Polsterungen'||el.value==='@polster')S.formDirty=true;render();return;}if(el.matches('[data-keep]')){const key=el.dataset.keep;S.order.keep_fields=el.checked?[...new Set([...S.order.keep_fields,key])]:S.order.keep_fields.filter(k=>k!==key);S.orderDirty=true;updatePositionControls();}if(el.matches('[data-p]')){syncDraft();S.formDirty=true;if(['nose','backrest','nose_length','nose_width'].includes(el.dataset.p)){shapeChange(el.dataset.p);return;}
if(['work','execution'].includes(el.dataset.p)){
 changeArt(S.draft);
 render();$('p_'+el.dataset.p)?.focus({preventScroll:true});return;
}
if(el.dataset.p==='allow_rotation'){S.draft.rotation_manual=true;askRotation(S.draft);}
if(el.dataset.p==='fabric.pattern_status'){
 const f=S.draft.fabric;f.patterned=el.value==='pattern';
 if(!f.patterned)f.rapport_kett=f.rapport_schuss=0;
 rotationDefault(S.draft);render();return;
}if(el.dataset.p==='fabric.patterned'){ render(); }else if(el.dataset.p==='fabric.id'){const selected=articleList('fabric').find(f=>f.id===el.value);S.draft.fabric={...snapshot(selected||emptyFabric()),mode:'new',provided_ref:'',available_length:''};rotationDefault(S.draft);render();}else if(el.dataset.p==='fabric.mode'){if(S.draft.fabric.mode==='new')S.draft.fabric={...snapshot(emptyFabric()),mode:'new',provided_ref:'',available_length:''};else{S.draft.fabric={mode:'provided',width:'',available_length:'',provided_ref:'',rapport_kett:0,rapport_schuss:0,patterned:false,pattern_status:'unknown'};for(const k of ['width','available_length'])if(S.order.keep_fields.includes('fabric.'+k)&&S.draft.provided_defaults)S.draft.fabric[k]=S.draft.provided_defaults[k];S.draft.fabric.id='provided:';S.draft.fabric.roll_id=crypto.randomUUID();S.draft.fabric.name='Bereitgestellter Stoff';S.draft.fabric.price_lfm=null;}rotationDefault(S.draft);render();}else{updateVisibility();updatePreview();updatePositionControls();}}if(el.matches('[data-header="billing"]')&&S.draft&&!S.edit&&!S.formDirty)S.draft.billing=S.order.billing;if(el.matches('[data-header="customer_id"]')){S.order.customer_no=S.customers.find(c=>c.id===el.value)?.number||'';const input=document.querySelector('[data-header="customer_no"]');if(input)input.value=S.order.customer_no;render();}});
async function goHome(){if(!protectForm())return;if(S.orderDirty&&S.order&&!S.order.id&&!confirm('Nicht gespeicherten Angebotsentwurf verwerfen?'))return;if(S.orderDirty&&S.order?.id)await persist();if(!protectForm())return;S.view='home';S.calcReturn=null;S.order=null;S.draft=null;S.formDirty=false;S.orderDirty=false;await bootstrap();render();}
$('homebutton').addEventListener('click',()=>run(goHome));
$('settingsbutton').addEventListener('click',()=>run(async()=>settingsDialog()));
$('stopbutton').addEventListener('click',()=>run(async()=>{if(!protectForm())return;if(document.querySelector('[data-unsaved="true"]'))throw new Error('Geänderte Menge bitte zuerst speichern oder das Rabattfeld verlassen.');if(S.orderDirty&&S.order&&!S.order.id&&!confirm('Ungespeicherten Angebotsentwurf verwerfen?'))return;if(S.orderDirty&&S.order?.id)await persist();searchWorker?.terminate();await api('/api/shutdown',{});$('maincontent').innerHTML='<section class="panel"><div class="panelbody"><h1>Freiraum wurde beendet.</h1><p>Die gespeicherten Angebote bleiben lokal erhalten. Dieses Fenster kann geschlossen werden.</p></div></section>';$('nav').innerHTML='';document.querySelectorAll('header button').forEach(b=>b.disabled=true);}));
window.addEventListener('beforeunload',e=>{if(S.mailDirty||S.settingsFormDirty||S.areaEntryDirty||S.customerFormDirty||S.formDirty||S.orderDirty||document.querySelector('[data-unsaved="true"]')){e.preventDefault();e.returnValue='';}});
document.addEventListener('keydown',e=>{if(S.view==='cut'&&!e.target.matches('input,textarea,select')&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();moveCut(e.key==='ArrowRight'?1:-1);}});
$('settingsDialog').addEventListener('cancel',e=>{if(S.busy){e.preventDefault();return;}if(S.settingsFormDirty){e.preventDefault();toast('Ungespeicherte Einstellungen. Bitte speichern oder über Schließen bewusst verwerfen.',true);}});
$('customerDialog').addEventListener('cancel',e=>{if(S.customerFormDirty){e.preventDefault();toast('Ungespeicherte Kundeneingaben. Bitte speichern oder über Schließen bewusst verwerfen.',true);}});
function binButton(kind,id,name){
 return `<button data-action="recycle" data-kind="${kind}" data-id="${esc(id)}" data-name="${esc(name)}" aria-label="${esc(name)} löschen" title="${esc(name)} löschen">🗑</button>`;
}
function binView(){
 const groups=[['order','Gelöschte Angebote'],['customer','Gelöschte Kunden']];
 return '<h1>Papierkorb</h1>'+groups.map(([kind,title])=>`<section class="panel"><div class="panelhead"><h2>${title}</h2></div>${S.trash.filter(r=>r.kind===kind).map(r=>`<div class="panelbody"><strong>${esc(r.name)}</strong><p>Verbindungen: ${r.linked.map(esc).join(', ')||'keine'}</p><button data-action="restore" data-kind="${kind}" data-id="${esc(r.id)}">Wiederherstellen</button></div>`).join('')||'<p class="panelbody">Keine Einträge.</p>'}</section>`).join('');
}
function categoryArea(){
 let area=S.order.work_areas.find(a=>a.id===S.order.category_area);
 if(!area){area={id:crypto.randomUUID(),name:'Polsterungen',category:'Polsterungen',subcategory:'Sitzplatte glatt'};S.order.work_areas.push(area);S.order.category_area=area.id;}
 return area.id;
}
function areaChooser(){
 const p=S.draft;
 return '<section class="panelbody areahead">'+field('Arbeitsbereich','area_id',p.area_id||'',{keep:true,options:[['','Bitte wählen'],...(p.area_id && p.area_id===S.order.category_area?[]:[['@polster','Polsterungen']]),...S.order.work_areas.filter(a=>a.id!==S.order.category_area||p.area_id===a.id).map(a=>[a.id,a.category==='Polsterungen'?(a.name && a.name!==a.category?a.name+' · '+a.category:a.category):areaLabel(a.id)])]})+field('Abrechnung','billing',p.billing,{options:[['FA','Facharbeiter (FA)'],['FaR','Facharbeiter Regie (FaR)']]})+'</section>';
}
function catalogDisplay(p){
 const f=p.fabric;
 if (!f.id) return '';
 const article=articleList('fabric').find(a=>a.id===f.id);
 const changed=article&&['width','price_lfm','patterned','rapport_kett','rapport_schuss','name'].some(k=>snapshot(article)[k]!==((k==='rapport_kett'?f.source_kett:k==='rapport_schuss'?f.source_schuss:undefined)??f[k]));
 return `<div class="catalogsnapshot full">${[f.supplier,f.collection,f.cloth,f.color].filter(Boolean).map(esc).join(' · ')} · EK netto ${square(sourceNumber(f.net_ek))} · VK brutto ${square(sourceNumber(f.gross_vk))} · ${statusOf(f)==='plain'?'ohne Muster':statusOf(f)==='unknown'?'Musterstatus offen':'mit Muster'} · Breite <b>${fmt(f.width)} cm</b>${f.price_lfm==null?'':' · Früherer Testpreis '+fmt(f.price_lfm)+' EUR/lfm'}${changed?`<details><summary>Artikel im Angebot geändert</summary>Aktuell ${fmt(article.width)} cm · VK brutto ${square(sourceNumber(article.gross_vk))}. <button data-action="catalog-refresh">Aktuellen Artikelstand übernehmen</button></details>`:''}</div>`;
}
function suppliedPicker(p){
 if(p.fabric.mode!=='provided')return '';
 const rolls=new Map(S.order.items.filter(x=>x.fabric.mode==='provided').map(x=>[x.fabric.roll_id||x.fabric.id,x.fabric]));
 return `<label>Stoffbahn auswählen<select id="rollPicker"><option value="">Neue eigene Bahn</option>${[...rolls].map(([id,f],i)=>`<option value="${esc(id)}" ${(p.fabric.roll_id||p.fabric.id)===id?'selected':''}>Bahn ${i+1} · ${esc(f.name)} · ${fmt(f.width)} cm · ${fmt(f.available_length/100,5)} lfm</option>`).join('')}</select></label>`;
}
async function extraAction(action,el){
 if (action === 'choose-position') {
   if(!protectForm())return true;
   const positions = el.dataset.steps.split(',').map(n=>S.order.items.find(p=>p.seq===Number(n)));
   const dialog = $('positionChooser');
   dialog.innerHTML = '<div class="dialogbody"><h2 id="chooserTitle">Originalposition auswählen</h2>'+
     positions.map(p=>'<p>'+posLink(p)+'</p>').join('')+'<button data-action="close-dialog" data-dialog="positionChooser">Schließen</button></div>';
   dialog.showModal();
   return true;
 }
 if (action === 'edit' && $('positionChooser').open) $('positionChooser').close();
 if(action.startsWith('b7-')){if(protectForm())await calculationAction(action.slice(3),el);return true;}
 if(action==='position-photos'){
   if((!S.edit||S.formDirty)&&!confirm('Position vor dem Hinzufügen von Fotos übernehmen?'))return true;
   await saveCurrentPosition();render();await openPhotos(null,S.draft);return true;
 }
 if(action==='position-services'){positionExtrasDialog();return true;}
 if(action==='attach-work'){await attachWork();return true;}
 if(['recycle','restore'].includes(action)){
  if(!protectForm())return true;
  if(action!=='restore'&&!confirm(el.dataset.name+(action==='purge'?' endgültig löschen?':' in den Papierkorb verschieben?')))return true;
  await api('/api/recycle',{action:action==='recycle'?'remove':action,kind:el.dataset.kind,id:el.dataset.id,confirm:action==='purge'?el.dataset.id:null});
  await bootstrap();render();return true;
 }
 if(action==='client-link'){customerDialog('edit',el.dataset.id);return true;}
 if(action==='back-offers'){await goHome();return true;}
 if(action==='bin'){S.view='bin';render();return true;}
 if(action==='discard-header'){if(S.order.id){S.order=await api('/api/order/'+S.order.id);S.orderDirty=false;render();}else newOrder();return true;}
 if(action==='change-customer'){
  const old=S.order.customer;const dialog=$('customerDialog');
  dialog.innerHTML=`<div class="dialogbody"><h2>Kunde ändern</h2><p>Bisher: ${esc(old.name)}</p><label>Kunden suchen<input type="search" id="customerEditSearch"></label><label>Neuer Kunde<select id="customerPicker">${S.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label><button data-action="confirm-customer">Auswahl übernehmen</button><button data-action="close-dialog" data-dialog="customerDialog">Abbrechen</button></div>`;dialog.showModal();return true;
 }
 if(action==='confirm-customer'){
  const c=S.customers.find(c=>c.id===$('customerPicker').value);
  if(!c||!confirm('Kunde von '+S.order.customer.name+' zu '+c.name+' ändern?'))return true;
  const old=clone(S.order);S.order.customer_id=c.id;S.order.customer_no=c.number;S.order.confirm_customer=c.id;
  try{await persist(false);}catch(e){S.order=old;throw e;}
  $('customerDialog').close();render();return true;
 }
 return false;
}
document.addEventListener('change',e=>{
 const el=e.target;if(el.id==='rollPicker'){
  syncDraft();const f=S.order.items.find(p=>(p.fabric.roll_id||p.fabric.id)===el.value)?.fabric;
  if(f)S.draft.fabric=clone(f);else Object.assign(S.draft.fabric,{id:'provided:',roll_id:crypto.randomUUID(),provided_ref:'',patterned:false,pattern_status:'unknown',rapport_kett:0,rapport_schuss:0});
  rotationDefault(S.draft);S.formDirty=true;render();
 }
 if(el.dataset.p==='allow_rotation'){
 const f=S.draft.fabric;
 if(!el.checked&&statusOf(f)==='plain')toast('Ohne Drehen sind weniger Varianten möglich. Der Verbrauch kann steigen.');
 }
},true);
function markProblems(){
 const wrong=[];
 if(S.view==='order'){if(!S.order.title.trim())wrong.push('h_title');if(!S.order.customer_id)wrong.push('h_customer_id');}
 if(S.view==='measure'){
 const ranges={length:[.1,10000],width:[.1,1000],quantity:[1,1000],plate_thickness:[0,100],foam_height:[0,200],allowance:[1,10],fabric_width:[.1,1000],fabric_available_length:[.001,1000]};
 for(const [key,[lo,hi]] of Object.entries(ranges)){const el=$('p_'+key);if(!el||!el.offsetWidth)continue;const v=Freiraum.n(el.value);if(!el.value.trim()||!Number.isFinite(v)||v<lo||v>hi||(key==='quantity'&&!Number.isInteger(v)))wrong.push(el.id);}
 for(const id of ['p_area_id','p_work','p_fabric_provided_ref']){const el=$(id);if(el&&el.offsetWidth&&!el.value.trim())wrong.push(id);}
 }
 for(const id of wrong)$(id)?.setAttribute('aria-invalid','true');$(wrong[0])?.focus();
}
document.addEventListener('input',e=>{if(e.target.hasAttribute('aria-invalid')){e.target.removeAttribute('aria-invalid');markProblems();}});

document.addEventListener('DOMContentLoaded',()=>run(async()=>{await bootstrap();render();void offlineCheck();}));
