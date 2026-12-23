'use strict';
// B7 presentation. valuation.js remains the source of booked amounts and tax.
function rememberCalculation(){
  const root=$('maincontent');
  const sections=[...root.querySelectorAll('.calc-fold')];
  S.calcExpanded=new Set(sections.filter(d=>d.open).map(d=>d.dataset.section));
  S.calcPlace={
    y:window.scrollY,
    rows:[...root.querySelectorAll('.positions[open]')].map(d=>d.dataset.member),
    scroll:[...root.querySelectorAll('.b7scroll')].map(t=>t.scrollLeft)
  };
}
function restoreCalculation(){
  const place=S.calcPlace;
  if(!place)return;
  document.querySelectorAll('.calc-fold .positions').forEach(d=>d.open=place.rows.includes(d.dataset.member));
  document.querySelectorAll('.calc-fold .b7scroll').forEach((t,i)=>t.scrollLeft=place.scroll[i]||0);
  window.scrollTo(0,place.y);
}
function costPanel(key,body){
  const amount=S.order.valuation?.areas?.[key];
  return `<details class="calc-fold panel" data-section="${key}" ${S.calcExpanded?.has(key)?'open':''}>
    <summary><span class="fold-arrow" aria-hidden="true"></span><strong>${key==='Stoff'?'Stoffe':key}</strong>
    <b class="area-total">${moneyText(amount)}</b></summary><div class="panelbody">${body}</div></details>`;
}
function editLink(action,id,label,extra=''){
  return `<a class="b7link" href="#bearbeiten" data-action="b7-${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</a>`;
}
function costButton(action,id,label,extra=''){
  return `<button type="button" data-action="b7-${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`;
}
const detailRow=cells=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
function costTable(headers,rows,sub=false){
  const table=`<table class="b7table"><thead><tr>${headers.map(k=>`<th scope="col">${esc(k)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
  return sub?table:`<div class="b7scroll">${table}</div>`;
}
const note=text=>`<p class="b7info">${esc(text)}</p>`;
const exactMoney=v=>moneyText(currency(cents(v)));
function needText(g){
 const plan=g.chosen||g.result.variants[0];
 return plan?fmt(plan.length/100,6)+' lfm'+(g.chosen?'':' · Vorschlag'):
   g.result.message||'Keine passende Anordnung';
}
function materialNotes(o){
 const lines=[];
 if(o.items.some(Freiraum.needsFabric))lines.push('Kunden-PDF gesperrt. Stoff auswählen oder „Stoff vorhanden“ setzen.');
 for(const p of o.items)if(Freiraum.missing(p))lines.push('Pos. '+p.seq+' · '+Freiraum.missing(p));
 if(o.items.some(p=>p.backrest&&!p.r1))lines.push('Formlehne · Oben und unten sind dokumentiert. Die Berechnung bleibt rechteckig.');
 if(o.items.some(p=>Freiraum.patterned(p.fabric)))lines.push('Muster am Werktisch ausrichten. Drehung nur gemeinsam bei Freigabe aller Positionen.');
 return lines;
}
function fabricSection(groups){
  let rows='';
  for(const g of groups){
    const anchor=g.items[0].id,f=g.fabric,stock=f.mode==='provided';
    const qty=stock?f.available_length/100:S.order.fabric_overrides[g.key];
    const valid=g.chosen&&g.committed.valid;
    const price=decimal(f.gross_vk);
    const same=g.items.every(p=>{
      const v=decimal(p.fabric.gross_vk);
      return v&&price&&v.n*price.d===price.n*v.d;
    });
    const amount=!stock&&valid&&same?exactMoney(times(decimal(qty),price)):'offen';
    const members=g.items.map(p=>detailRow([posLink(p,String(p.seq)),esc(p.label||p.work),p.quantity,
      editLink('fabric',p.id,'Stoff wählen')])).join('');
    const orderText=stock?'Vorrat '+fmt(qty,6)+' lfm':qty==null?'offen':fmt(qty,6)+' lfm';
    const need=esc(needText(g));
    const unit=stock?'bereitgestellt':same?sourceNumber(f.gross_vk):null;
    rows+=detailRow([`<strong>${esc(stockName(f))}</strong>`,g.items.map(p=>p.seq).join(', '),need,
      editLink('quantity',anchor,orderText),stock?unit:moneyText(unit),amount]);
    const info=g.committed.stripError?note(g.committed.stripError):stock?note(cutStatus(g)+' · Preisbehandlung offen'):!valid||!g.committed.manual?note('Variante und Bestellmenge sind noch zu bestätigen.'):'';
    rows+=`<tr><td colspan="6" class="subrow"><details class="positions" data-member="${anchor}">
     <summary>Positionen und Zuschnitt</summary>
     ${costTable(['Pos.','Bezeichnung','Stück','Stoff ändern'],members,true)}
     ${info}${note((f.source||'Quelle offen')+' · '+fmt(f.width)+' cm Breite')}
     <div class="b7actions">${costButton('quantity',anchor,stock?'Vorrat ändern':'Menge ändern')}${costButton('plan',anchor,'Anordnung ansehen')}</div>
    </details></td></tr>`;
  }
  for(const p of S.order.items.filter(Freiraum.needsFabric)){
    rows+=detailRow([editLink('fabric',p.id,'Stoffbedarf offen · Stoff wählen'),posLink(p,String(p.seq)),esc(p.label||p.work),'—','—','offen']);
  }
  return costPanel('Stoff',rows?costTable(['Stoff','Pos.','Bedarf','Bestellung','Preis / lfm','Betrag'],rows):note('Keine Stoffbahn erfasst.'));
}
function foamSection(o){
  if(o.items.length&&o.items.every(p=>p.execution==='K'))return '';
  const articles=new Map(articleList('foam').map(a=>[a.id,a]));
  const rows=o.items.map(p=>{
    if(p.execution==='K')return '';
    const stock=p.foam_mode==='existing',article=articles.get(p.foam_article);
    const area=materialArea(p);
    if(p.r1&&p.backrest){
      const block=foamCost(p,article);
      return detailRow([posLink(p,String(p.seq)),stock?'Vorhanden':editLink('foam',p.id,article?.name||'Qualität wählen'),
        p.quantity,shown(asNumber(block.amount),'m³'),posLink(p,p.top_cm+' / '+p.bottom_cm+' cm'),'Formschaum',
        stock?'—':shown(Freiraum.n(block.price)>0?Freiraum.n(block.price):null,'€/m³'),stock?'Bestand':exactMoney(block.cost)]);
    }
    const rate=decimal(article?.raw?.cmVK);
    const amount=p.foam_kind==='Normal'?times(area,decimal(p.foam_height),rate):null;
    return detailRow([posLink(p,String(p.seq)),stock?'Vorhanden':editLink('foam',p.id,article?.name||'Qualität wählen'),
      p.quantity,shown(area?Number(area.n)/Number(area.d):null,'m²'),editLink('height',p.id,fmt(p.foam_height,6)+' cm'),
      stock?'Bestand':editLink('processing',p.id,p.foam_kind||'Offen'),
      stock?'—':shown(sourceNumber(article?.raw?.cmVK),'€/(m²·cm)'),stock?'Bestand':exactMoney(amount)]);
  }).join('');
  return costPanel('Schaum',rows?costTable(['Pos.','Qualität','Stück','Fläche / Volumen','Stärke','Verarbeitung','Preis','Betrag'],rows):note('Keine Positionen.'));
}
function fleeceSection(o){
  if(o.items.length&&o.items.every(p=>p.execution==='K'))return '';
  const ref=fleeceReference(o,bookCache.get(o.pricing==='4.0'?workVersion(o):o.catalog_versions?.work),fleeceCache.get(o.catalog_versions?.foam));
  const rate=sourceNumber(ref?.raw),waste=o.settings.vlies_waste;
  const area=o.items.some(Freiraum.missing)?null:o.items.filter(p=>p.execution!=='K'&&o.work_areas.find(a=>a.id===p.area_id)?.category==='Polsterungen').reduce((sum,p)=>sum+Freiraum.size(p).length*Freiraum.size(p).width*p.quantity/10000,0);
  return costPanel('Vlies',`<div class="b7line"><span>Vlies inklusive ${editLink('waste','',fmt(waste,6)+' % Verschnitt')}</span><span>${moneyText(o.valuation?.areas?.Vlies)}</span></div>`+
    note(`${shown(area,'m²')} Materialfläche · Gesamtbedarf ${shown(o.items.length&&area!=null?area*(1+waste/100):null,'m²')} × ${shown(rate,'€/m²')} · ${ref?.cell?(ref.material?'Quelle_Arbeit.xlsx · Material · ':'Quelle_Schaum.xlsx · ')+esc(ref.cell):'Quelle offen'}`));
}
const asNumber=v=>v?Number(v.n)/Number(v.d):null;
function accessorySection(o){
  const work=bookCache.get(workVersion(o))||[];
  const rows=o.items.flatMap(p=>accessories(p,work).map(x=>detailRow([
    posLink(p,String(p.seq)),esc(x.name),fmt(x.quantity,6)+' '+x.unit,x.provided?'—':moneyText(x.price),x.provided?'—':exactMoney(x.amount)
  ]))).join('');
  return rows?costPanel('Zubehör',costTable(['Pos.','Material','Bedarf','Einzelpreis','Betrag'],rows)):'';
}
function laborSection(o){
  const records=bookCache.get(workVersion(o))||[],groups=new Map(),manual=[];
  for(const p of o.items){
    const e=plateEstimate(p,records);
    const key=JSON.stringify([e?.size,e?.hours,e?.rate,p.billing]);
    const g=groups.get(key)||{e,billing:p.billing,qty:0,seq:[]};
    g.qty+=p.quantity;g.seq.push(posLink(p,String(p.seq)));groups.set(key,g);
    const hours='entered_hours' in p?p.entered_hours:p.labor_hours;
    if(hours!=null)manual.push(`Pos. ${p.seq} · ${shown(hours,'h')}`);
  }
  const rows=[...groups.values()].map(({e,billing,qty,seq})=>{
    const hours=times(decimal(e?.hours),decimal(qty));
    const unit=v=>v==null?'offen':Number(v).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:6})+' h';
    return detailRow([esc(e?.size||'Offen'),seq.join(', '),qty,unit(e?.hours),
      unit(hours?Number(hours.n)/Number(hours.d):null),esc(billing)+' · '+shown(e?.rate,'€/h'),exactMoney(times(hours,decimal(e?.rate)))]);
  }).join('')+o.items.flatMap(p=>autoRows(p,records).map(x=>detailRow([
    esc(x.name),posLink(p,String(p.seq)),x.qty,shown(x.each,'h'),shown(asNumber(x.hours),'h'),
    p.billing+' · '+shown(x.rate,'€/h'),exactMoney(x.amount)
  ]))).join('');
  return costPanel('Arbeitszeit',(rows?costTable(['Klasse / Leistung','Pos.','Anzahl','Zeit je Einheit','Gesamtzeit','Satz','Betrag'],rows):note('Keine Positionen.'))+
    (manual.length?note('Frühere Stundenangaben, getrennt vom Quellenansatz · '+manual.join(' · ')):'')+workButton(o));
}
function extrasSection(o){
  const rows=[],old=[];
  function entry(r,v,billing,i,p,key,x){
    const src=p?posLink(p,'Pos. '+p.seq):'Auftrag';
    const attr=`data-index="${i}" data-key="${key}"`;
    const detail=x?[x.qty!=null?'Menge '+x.qty:'',x.amount!=null?moneyText(x.amount):'',x.basis||''].filter(Boolean).join(' · '):'';
    const label=r?.name||'Altstand';
    const name=p?esc(label):editLink('extra-edit','',label,attr);
    if(x&&!x.selected){
      if(detail)old.push(`<p>${name} · ${esc(detail)}</p>`);
      return;
    }
    const rate=sourceRate(bookCache.get(v)||[],billing);
    const hourly=r?.sheet==='Pauschalen',fixed=r?.sheet==='Zusätze';
    const formula=hourly?`${fmt(r.value,6)} h × ${moneyText(rate)}/h`:fixed?'Einmalig':'Manuelle Angabe';
    const value=hourly?times(decimal(r.value),decimal(rate)):fixed?decimal(r.value):null;
    rows.push(detailRow([src,name+(detail?note('Manuell · '+detail):''),formula,
      costButton('extra-remove',p?.id||'','Entfernen',attr),exactMoney(value)]));
  }
  for(const p of o.items){
    const sel=p.position_services;
    for(const x of freeRows(p,bookCache.get(sel?.version)||[])){
      rows.push(detailRow([posLink(p,'Pos. '+p.seq),esc(x.name)+' · frei',
        x.hours?esc(x.value)+' h × '+moneyText(x.rate)+'/h':'Einmalig',
        posLink(p,'Bearbeiten'),exactMoney(x.amount)]));
    }
    if(sel)for(const i of sel.indices)entry(services(sel.version)[i],sel.version,p.billing,i,p,'position');
  }
  for(const [key,v] of [['extras',o.catalog_versions?.work],['extra_work_items',o.extra_work_version]]){
    const rows=key==='extras'?extraRows(o):services(v);
    for(const [i,x] of Object.entries(o[key]||{}))entry(rows[i],v,o.billing,i,null,key,x);
  }
  return costPanel('Extras',(rows.length?costTable(['Pos. / Auftrag','Leistung','Ansatz','Aktion','Betrag'],rows.join('')):note('Keine Extras ausgewählt.'))+
    `<div class="b7actions">${workVersion(o)||o.items.some(p=>p.position_services)?costButton('extra-add','','+ Extra hinzufügen'):workButton(o)}</div>`+
    (old.length?'<details><summary>Frühere manuelle Angaben ohne aktiven Ansatz</summary>'+old.join('')+'</details>':''));
}
function calcView(){
  const o=S.order;
  const old=o.items.filter(p=>p.plate_manual!=null||p.foam_manual!=null||p.fabric.price_lfm!=null||p.labor_hours!=null);
  const legacy=old.length?'<details><summary>Bisherige Testansätze</summary>'+costTable(['Pos.','Platte','Schaum','Arbeitszeit','Stoffpreis'],old.map(p=>detailRow([posLink(p,String(p.seq)),shown(p.plate_manual,'€'),shown(p.foam_manual,'€'),shown(p.labor_hours,'h'),shown(p.fabric.price_lfm,'€/lfm')])).join(''))+'</details>':'';
  return '<div class="titleline"><h1>Kalkulation</h1><button data-action="delivery">Übergabe &amp; Ausgabe</button></div>'+context()+materialNotes(o).map(note).join('')+fabricSection(plans())+foamSection(o)+fleeceSection(o)+accessorySection(o)+laborSection(o)+extrasSection(o)+legacy+totalsPanel(o);
}

// A change can split a cut or merge it with another. Preserve only selections
// that still describe the full set of pieces and the same geometry.
function invalidateChangedCuts(before,after){
  const groups=o=>Freiraum.groupFabrics(o.items,new Set([...Object.keys(o.cut_choices),...Object.keys(o.fabric_overrides)]));
  const prior=new Map(groups(before).map(g=>[g.key,Freiraum.planKey(g)]));
  const next=new Map(groups(after).map(g=>[g.key,Freiraum.planKey(g)]));
  for(const key of new Set([...prior.keys(),...next.keys()])){
    if(prior.get(key)===next.get(key))continue;
    delete after.cut_choices[key];
    delete after.fabric_overrides[key];
  }
}
function calcModal(title,body,apply,{setup,save='Speichern',more=''}={}){
  const dlg=$('calcEditor'),y=window.scrollY;
  dlg.setAttribute('aria-labelledby','editTitle');
  dlg.innerHTML=`<form><div class="dialoghead"><h2 id="editTitle">${esc(title)}</h2></div>
   <div class="dialogbody">${body}<p class="notice error" id="calcError" role="alert" hidden></p></div>
   <div class="dialogfooter"><button id="cancelCalc" type="button">Abbrechen</button>
   <button class="primary" id="commitCalc" type="submit" value="one">${esc(save)}</button>${more}</div></form>`;
  const form=dlg.querySelector('form');
  function finish(){
    dlg.close();dlg.replaceChildren();window.scrollTo(0,y);
  }
  $('cancelCalc').onclick=()=>{finish();render();};
  dlg.oncancel=e=>{e.preventDefault();if(!S.busy){finish();render();}};
  form.oninput=()=>{form.dataset.unsaved='true';$('calcError').hidden=true;};
  form.onsubmit=e=>{
    e.preventDefault();
    const mode=e.submitter?.value||'one',values=Object.fromEntries(new FormData(form));
    run(async()=>{
      const original=S.order,copy=clone(original);
      try{
        if(apply(copy,values,mode)===false)return;
        dlg.inert=true;
        if(JSON.stringify(original)!==JSON.stringify(copy)){
          S.order=copy;
          await persist(false);
          if(S.edit&&!S.formDirty)S.draft=clone(S.order.items.find(x=>x.id===S.edit));
        }
        finish();
        previewChoices.clear();
        render();window.scrollTo(0,y);
      }catch(error){
        if(S.order===copy)S.order=original;
        const box=$('calcError');
        if(!box)throw error;
        box.hidden=false;box.textContent=error.message;box.scrollIntoView({block:'nearest'});
      }finally{dlg.inert=false;}
    });
  };
  setup?.(form);
  dlg.showModal();
}
const editNumber=(label,value)=>`<label>${esc(label)}<input inputmode="decimal" name="value" value="${esc(value)}"></label>`;
function readNumber(raw,min,max){
  const n=sourceNumber(raw);
  must(n!==null&&n>=min&&n<=max,`Wert von ${fmt(min,3)} bis ${fmt(max)} eingeben.`);
  return n;
}
function selection(label,items,selected){
  return `<label>${esc(label)}<select name="value">${items.map(([key,text])=>`<option value="${esc(key)}" ${key===selected?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
}
function materialEditor(kind,p,g){
  const fabric=kind==='fabric',books=articleList(kind),current=fabric?p.fabric.id:p.foam_article;
  const members=fabric&&g?g.items:[p];
  const list=members.map(p=>`<li>Pos. ${p.seq} · ${esc(p.label||p.work)} · ${p.quantity} Stück</li>`).join('');
  const body=`<label>${fabric?'Stoff':'Schaum'} suchen<input type="search" id="materialQuery" autocomplete="off" placeholder="Suchbegriff"></label>
   <label>${fabric?'Stoffqualität':'Schaumqualität'}<select name="article" id="materialChoice"></select></label><p id="materialInfo"></p>`+
   (fabric?`<p>Aktueller Zuschnitt · ${esc(g?stockName(g.fabric):'Stoff offen')}</p><ul>${list}</ul>`+
     note((g?.fabric.mode==='provided'?'Die Auswahl eines Artikels ersetzt die Zuordnung zum Kundenstoff. ':'')+
     'Betroffene Zuschnitte und Bestellmengen nach dem Wechsel neu bestätigen.'):'')+
   note('Auswahl aus dem im Angebot gespeicherten Quellenstand.');
  const setup=()=>{
    const search=$('materialQuery'),choice=$('materialChoice');
    function info(){
      const row=books.find(r=>r.id===choice.value);
      $('materialInfo').textContent=row?(fabric?`${fmt(row.width)} cm Breite · ${moneyText(row.gross_vk)} / lfm`:p.r1&&p.backrest?shown(Freiraum.n(row.raw?.cmVK_Mass)>0?Freiraum.n(row.raw.cmVK_Mass):null,'€/m³'):shown(sourceNumber(row.raw?.cmVK),'€/(m²·cm)')):'';
    }
    function filter(){
      const words=search.value.trim().toLocaleLowerCase('de').split(/\s+/);
      const hits=books.filter(r=>words.every(w=>r.name.toLocaleLowerCase('de').includes(w)));
      choice.replaceChildren(new Option(hits.length?'Bitte auswählen':'Keine Treffer',''));
      for(const r of hits)choice.add(new Option(r.name,r.id));
      if(!search.value&&hits.some(r=>r.id===current))choice.value=current;
      info();
    }
    search.oninput=filter;choice.onchange=info;filter();
  };
  calcModal(`${fabric?'Stoff':'Schaumqualität'} · Position ${p.seq}`,body,(copy,values,mode)=>{
    const row=books.find(r=>r.id===values.article);
    must(row,'Bitte einen Artikel aus der Liste wählen.');
    if(!fabric){
      const item=copy.items.find(x=>x.id===p.id);
      must(item.foam_mode==='new','Vorhandener Schaum bleibt unverändert.');
      item.foam_article=row.id;
      return;
    }
    must(Number(row.width)>0,'Stoffbreite fehlt. Bitte einen anderen Artikel auswählen.');
    const all=mode==='all',selected=all?members:[p];
    if(all&&!confirm(`${row.name} für alle Positionen dieses Zuschnitts übernehmen?\n${selected.map(x=>`Pos. ${x.seq} · ${x.label||x.work} · ${x.quantity} Stück`).join('\n')}`))return false;
    const ids=new Set(selected.map(x=>x.id));
    for(const item of copy.items){
      if(!ids.has(item.id)||item.fabric.mode==='new'&&item.fabric.id===row.id)continue;
      item.fabric={...snapshot(row),mode:'new',available_length:null,provided_ref:''};
      rotationDefault(item);Freiraum.validate(item);
    }
    invalidateChangedCuts(S.order,copy);
  },{setup,save:fabric?'Nur diese Position ändern':'Speichern',
     more:fabric&&members.length>1?`<button type="submit" value="all" id="allFabric">Alle ${members.length} Positionen dieses Zuschnitts ändern</button>`:''});
}
function addServiceEditor(){
  const o=S.order,version=workVersion(o);
  const options=[...(version?[['order','Gesamter Auftrag']]:[]),...o.items.filter(p=>p.position_services||version).map(p=>[p.id,`Pos. ${p.seq} · ${p.label||p.work}`])];
  const key=o.catalog_versions?.work?'extras':'extra_work_items';
  function assignment(order,id){
    const position=order.items.find(p=>p.id===id);
    const v=position?.position_services?.version||version;
    const used=i=>position?position.position_services?.indices.includes(i):order[key]?.[i]?.selected;
    return {position,v,used,rows:services(v)};
  }
  const body=selection('Gilt einmal für',options,options[0]?.[0])+
    '<label>Leistung<select name="service"></select></label>'+note('Der Ansatz wird einmal für die gewählte Position oder den gesamten Auftrag berücksichtigt.');
  calcModal('Extra hinzufügen',body,(copy,{value,service})=>{
    const {position,v,used,rows}=assignment(copy,value),i=Number(service);
    must(service&&rows[i]&&!(copy.section2&&reservedLabor(rows[i]))&&!used(i),'Eine noch nicht gewählte Leistung auswählen.');
    if(position){
      position.position_services??={version:v,indices:[]};
      position.position_services.indices.push(i);
    }else{
      must(value==='order'&&version,'Arbeitsquelle für den Auftrag fehlt.');
      copy[key]??={};copy[key][i]={...copy[key][i],selected:true};
    }
  },{setup:form=>{
    const target=form.elements.value,service=form.elements.service;
    target.onchange=()=>{
      const {position,v,used,rows}=assignment(o,target.value);
      service.replaceChildren(new Option('Bitte auswählen',''));
      rows.forEach((r,i)=>{
        if(o.section2&&reservedLabor(r))return;
        const basis=r.sheet==='Pauschalen'?shown(r.value,'h')+' × '+shown(sourceRate(bookCache.get(v),position?.billing||o.billing),'€/h'):moneyText(r.value);
        const opt=new Option(r.name+' · '+basis+(used(i)?' · gewählt':''),String(i));
        opt.disabled=!!used(i);service.add(opt);
      });
    };
    target.onchange();
  }});
}
function changeService(action,el,p){
  const i=Number(el.dataset.index),key=el.dataset.key;
  const row=p?services(p.position_services.version)[i]:key==='extras'?extraRows(S.order)[i]:services(S.order.extra_work_version)[i];
  const title=row?.name||'Extra';
  if(action==='extra-remove'){
    calcModal('Extra entfernen',note(title+' · '+(p?'Position '+p.seq:'gesamter Auftrag')+' entfernen?'),copy=>{
      if(p){
        const item=copy.items.find(x=>x.id===p.id);
        item.position_services.indices=item.position_services.indices.filter(k=>k!==i);
        if(!item.position_services.indices.length&&!item.position_services.free)delete item.position_services;
      }else copy[key][i].selected=false;
    },{save:'Entfernen'});
  }else{
    const x=S.order[key][i];
    calcModal(title,`<label><input name="selected" type="checkbox" ${x.selected?'checked':''}> Ausgewählt</label>`+
      [['qty','Menge'],['amount','Betrag (€)'],['basis','Bezugsgröße']].map(([k,l])=>`<label>${l}<input name="${k}" value="${esc(x[k]??'')}"></label>`).join('')+
      note('Manuelle Angaben bleiben getrennt vom einmaligen Quellenansatz.'),(copy,values)=>{
        copy[key][i]={...x,...values,selected:!!values.selected};
      });
  }
}
async function calculationAction(action,el){
  const p=S.order.items.find(p=>p.id===el.dataset.id);
  const g=p&&plans().find(g=>g.items.some(x=>x.id===p.id));
  const item=copy=>copy.items.find(x=>x.id===p.id);
  switch(action){
    case 'plan':
      S.planReturn=S.order.id;S.cutKey=g.key;S.cutDetail=!!g.chosen;S.page=0;
      previewChoices.clear();S.view='cut';render();window.scrollTo(0,0);break;
    case 'quantity':{
      const stock=g.fabric.mode==='provided';
      const current=stock?g.fabric.available_length/100:S.order.fabric_overrides[g.key]??(g.chosen?g.chosen.length/100:'');
      calcModal(stock?'Vorrat ändern':'Bestellmenge ändern',note(stockName(g.fabric))+
        note('Berechneter Stoffbedarf · '+needText(g))+note('Gemeinsam für Position '+g.items.map(x=>x.seq).join(', '))+
        editNumber(stock?'Verfügbarer Vorrat (lfm)':'Bestellung (lfm)',current)+
        (!stock&&!g.chosen?note('Zuerst unter „Anordnung ansehen“ eine Variante speichern.'):''),
        (copy,values)=>{
          const n=readNumber(values.value,.001,1000);
          if(stock)changeRollLength(copy,g.fabric,Freiraum.rounded(n*100));
          else{
            must(g.chosen,'Zuerst eine Variante speichern.');
            const test=Freiraum.quantities(g,g.chosen,n);must(test.valid,test.stripError||'Die Bestellung muss den Schnittbedarf decken.');
            copy.fabric_overrides[g.key]=n;
          }
        });break;
    }
    case 'fabric':case 'foam':materialEditor(action,p,g);break;
    case 'height':
      calcModal('Schaumstärke · Position '+p.seq,editNumber('Stärke (cm)',p.foam_height)+note('Die Stärke verändert die Schnittmaße und damit den Stoffbedarf. Nach dem Speichern den neuen Vorschlag prüfen und Variante sowie Bestellung erneut bestätigen.'),(copy,v)=>{
        item(copy).foam_height=readNumber(v.value,0,200);
        invalidateChangedCuts(S.order,copy);
      });break;
    case 'processing':
      calcModal('Verarbeitung · Position '+p.seq,selection('Verarbeitung',[['','Offen'],...legacyOptions('Normal',p.foam_kind)],p.foam_kind),
        (copy,v)=>{item(copy).foam_kind=v.value;});break;
    case 'waste':
      calcModal('Vliesverschnitt',editNumber('Verschnitt (%)',S.order.settings.vlies_waste)+note('Gilt für alle Polsterpositionen nur dieses Angebots. Der Standard für neue Angebote bleibt unverändert.'),
        (copy,v)=>{copy.settings.vlies_waste=readNumber(v.value,0,1000);});break;
    case 'extra-add':addServiceEditor();break;
    case 'extra-edit':case 'extra-remove':changeService(action,el,p);break;
  }
}
