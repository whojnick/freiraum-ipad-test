'use strict';
const cutFields=['plate','foam','extra','roll'];
const limits={plate:[0,100],foam:[0,200],extra:[1,10],roll:[0.1,1000]};
const bahn=p=>JSON.stringify([p.article,p.roll]);
const fmt=(n,d=2)=>Number(n).toLocaleString('de-AT',{maximumFractionDigits:d});
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let worker,group,result,variantIndex=0,pageIndex=0;
function validate(data){
  const bad=()=>{throw Error('Ungültige Zuschnittdaten. Maße, Format und gespeicherte Wahl prüfen.');};
  if(!data||data.format!==sample.format||data.version!==2||!data.plans||Array.isArray(data.plans)||typeof data.plans!=='object'||!Array.isArray(data.positions))bad();
  const {plans,...base}=data;
  validateLegacy({...base,format:legacySample.format,version:1,positions:data.positions.map(p=>{
    const row={...p};
    for(const k of cutFields){
      const n=row[k],[min,max]=limits[k];
      if(n!==null&&(!Number.isFinite(n)||n<min||n>max||Number(n.toFixed(2))!==n))bad();
      delete row[k];
    }
    return row;
  })});
  const groups=new Set(data.positions.map(bahn));
  for(const [key,p] of Object.entries(plans)){
    if(!groups.has(key)||!p||Object.keys(p).sort().join(',')!=='id,lfm'||
      typeof p.id!=='string'|| !/^[0-9a-f]+-[0-9a-f]+$/.test(p.id)||
      (p.lfm!==null&&(!Number.isFinite(p.lfm)||p.lfm<0.001||p.lfm>1000)))bad();
  }
}
function adapt(p){
  const out={...p,quantity:p.qty,allow_rotation:p.rotate,plate_thickness:p.plate,foam_height:p.foam,allowance:p.extra,plate_mode:'new',foam_mode:'new',
    fabric:{id:p.article,name:p.article,mode:'new',width:p.roll,patterned:false,rapport_kett:0,rapport_schuss:0,price_lfm:null}};
  return Freiraum.validate(out);
}
async function verifyImportedPlans(data){
  for(const [key,choice] of Object.entries(data.plans)){
    const rows=data.positions.filter(p=>bahn(p)===key);
    if(rows.some(p=>cutFields.some(k=>p[k]===null))||rows.reduce((n,p)=>n+p.qty,0)>2000)
      throw Error('Gesicherte Wahl enthält unvollständige oder zu viele Schnittteile.');
    const g=Freiraum.groupFabrics(rows.map(adapt))[0];
    const search=await new Promise((resolve,reject)=>{
      const job=new Worker('./worker.js');
      job.onmessage=e=>{job.terminate();resolve(e.data);};
      job.onerror=()=>{job.terminate();reject(Error('Gesicherte Wahl konnte nicht geprüft werden.'));};
      job.postMessage(g);
    });
    const v=search.variants?.find(v=>v.id===choice.id);
    if(!v||!Freiraum.quantities(g,v,choice.lfm).valid)throw Error('Gesicherte Variante oder Bestellung passt nicht zum Aufmaß.');
  }
}
function closeCut(){
  worker?.terminate();worker=null;group=null;result=null;$('cuts').hidden=true;
}
function startCut(){
  worker?.terminate();worker=null;result=null;pageIndex=0;$('variants').replaceChildren();$('drawing').replaceChildren();
  const key=$('group').value,rows=current.data.positions.filter(p=>bahn(p)===key);
  try{
    if(!rows.length)throw Error('Zuerst eine Position erfassen.');
    const incomplete=current.data.positions.filter(p=>p.article===rows[0].article && (p.roll===null||p.roll===rows[0].roll) && cutFields.some(k=>p[k]===null));
    if(incomplete.length)throw Error('Zuschnittmaße im Aufmaß ergänzen · Position '+incomplete.map(p=>p.seq).join(', '));
    if(rows.reduce((n,p)=>n+p.qty,0)>2000)throw Error('Die Testsuche unterstützt bis zu 2.000 Teile pro Bahn.');
    group=Freiraum.groupFabrics(rows.map(adapt))[0];
    $('cutStatus').textContent='Varianten werden auf dem Gerät berechnet …';
    const job=worker=new Worker('./worker.js');
    job.onerror=()=>{if(worker===job)$('cutStatus').textContent='Berechnung fehlgeschlagen. Offline-Bereitschaft prüfen.';job.terminate();};
    job.onmessage=e=>{
      job.terminate();if(worker!==job)return;
      result=e.data;
      if(result.status!=='ok'){$('cutStatus').textContent=result.message||'Keine passende Anordnung.';return;}
      const saved=current.data.plans[key];
      variantIndex=Math.max(0,result.variants.findIndex(v=>v.id===saved?.id));showPlan();
    };
    job.postMessage(group);
  }catch(e){$('cutStatus').textContent=e.message;}
}
function showPlan(){
  const key=$('group').value,plan=result.variants[variantIndex],saved=current.data.plans[key];
  const chosen=plan.id===saved?.id;
  const quantity=chosen?saved.lfm:null;
  const q=Freiraum.quantities(group,plan,quantity);
  const pages=Freiraum.pages(plan),page=pages[pageIndex];
  $('cutStatus').textContent=chosen && quantity!==null && q.valid?'Gespeicherter Zuschnittplan':chosen?'Variante gespeichert · Bestelllänge bestätigen':'Vorschau · Variante ausdrücklich speichern';
  const display=result.variants.slice(0,3);
  if(!display.includes(plan))display.push(plan);
  const savedPlan=result.variants.find(v=>v.id===saved?.id);
  if(savedPlan&&!display.includes(savedPlan))display.push(savedPlan);
  $('variants').innerHTML='<label>Variante auswählen<select id="variant">'+display.map(v=>'<option value="'+result.variants.indexOf(v)+'" '+(v===plan?'selected':'')+'>Variante '+(result.variants.indexOf(v)+1)+' · '+fmt(v.length/100,4)+' lfm</option>').join('')+'</select></label><button id="choose">Variante speichern</button><label>lfm Bestellung<input id="lfm" inputmode="decimal" '+(!chosen?'disabled':'')+' value="'+(quantity??'')+'" class="'+(quantity!==null?'confirmed':'')+'"></label><button id="confirmLength" '+(!chosen?'disabled':'')+'>Bestellung bestätigen</button>';
  const pieces=page.originalPieces;
  const measures=k=>[...new Set(group.items.map(p=>fmt(p[k])))].join(' / ');
  const cutArea=group.items.reduce((sum,p)=>{const a=Freiraum.cut(p);return sum+a.width*a.length*p.quantity;},0);
  const geometry={...page,last:pageIndex===pages.length-1,g:{...group,q}};
  $('drawing').innerHTML='<p>Schnittbedarf '+fmt(plan.length/100,4)+' lfm · '+page.repetitions+'× ausführen</p>'+draw(geometry)+
    '<p>Blau: Platte · durchgezogen: Schaum ('+measures('foam_height')+' cm) · punktiert: Plattenstärke ('+measures('plate_thickness')+' cm) · strichpunktiert: Zugabe ('+measures('allowance')+' cm) · grün: Restfläche und Reserve.</p>'+
    '<table><thead><tr><th>Originalposition</th><th>Schnitt L × B (cm)</th><th>Drehung</th></tr></thead><tbody>'+pieceTable(pieces)+'</tbody></table>'+
    '<p>Gesamtfläche '+(q.selected*group.fabric.width/10000).toFixed(2)+' m² · Schnittfläche '+(cutArea/10000).toFixed(2)+' m² · Verschnitt einschließlich Reserve '+((q.selected*group.fabric.width-cutArea)/10000).toFixed(2)+' m². Reserve einmal am Bahnende: '+fmt(q.reserve)+' cm.</p>'+
    '<button id="previous" '+(!pageIndex?'disabled':'')+'>← Zurück</button> Seite '+(pageIndex+1)+' von '+pages.length+' <button id="next" '+(pageIndex===pages.length-1?'disabled':'')+'>Weiter →</button><p>Begrenzte Variantensuche · bis zu drei Vorschläge · ohne Muster und Rapport.</p>';
  $('variant').onchange=e=>{variantIndex=Number(e.target.value);pageIndex=0;showPlan();};
  $('previous').onclick=()=>{pageIndex--;showPlan();};$('next').onclick=()=>{pageIndex++;showPlan();};
  $('lfm').oninput=e=>{e.target.className='dirty';};
  async function commit(lfm){
    const data=structuredClone(current.data);data.plans[key]={id:plan.id,lfm};
    current=await record(data);showPlan();note('Zuschnittwahl lokal gespeichert.');
  }
  $('choose').onclick=()=>run(()=>commit(chosen?quantity:null));
  $('confirmLength').onclick=()=>run(async()=>{
    const raw=$('lfm').value.trim().replace(',','.');
    if(!/^\d+(?:\.\d{1,6})?$/.test(raw)||!Freiraum.quantities(group,plan,Number(raw)).valid)throw Error('Bestelllänge muss mindestens dem Schnittbedarf entsprechen.');
    await commit(Number(raw));
  });
}
function pieceTable(pieces){
  const groups=new Map();
  for(const p of pieces){
    const text='Pos. '+p.position.seq+' · '+esc(p.position.label);
    const key='<td>'+text+'</td><td>'+fmt(p.length)+' × '+fmt(p.width)+'</td><td>'+(p.rotated?'90°':'0°')+'</td>';
    groups.set(key,(groups.get(key)||0)+1);
  }
  return [...groups].map(([row,n])=>'<tr>'+row.replace('</td>',' · '+n+' Stück</td>')+'</tr>').join('');
}
document.addEventListener('DOMContentLoaded',()=>{
  function allowChange(){
    const input=$('lfm');
    return !input?.classList.contains('dirty') || confirm('Unbestätigte Bestelllänge verwerfen?');
  }
  document.addEventListener('click',e=>{
    if($('cuts').hidden || !e.target.closest('button') || e.target.closest('#confirmLength'))return;
    if(!allowChange()){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  document.addEventListener('change',e=>{
    if($('cuts').hidden || !['slot','variant','group'].includes(e.target.id) || allowChange())return;
    if(e.target.id==='slot')e.target.value=slot;
    if(e.target.id==='variant')e.target.value=variantIndex;
    if(e.target.id==='group' && group)e.target.value=bahn(group.items[0]);
    e.stopImmediatePropagation();
  },true);
  $('cutOpen').onclick=()=>{
    if(!discard())return;closeEditor();
    const groups=new Map(current.data.positions.map(p=>[bahn(p),p.article+' · '+(p.roll??'offen')+' cm']));
    $('group').replaceChildren(...Array.from(groups,([key,label])=>new Option(label,key)));
    $('cuts').hidden=false;startCut();$('cuts').scrollIntoView();
  };
  $('group').onchange=startCut;$('back').onclick=()=>{closeCut();$('work').scrollIntoView();};
});