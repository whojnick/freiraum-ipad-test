/* Pure calculation functions. No DOM, network, prices inferred from Excel, or storage. */
const Freiraum = (() => {
  const EPS = 1e-7;
  const n = v => typeof v === 'string' ? Number(v.trim().replace(',', '.')) : Number(v);
  const rounded = v => Math.round(v * 1e6) / 1e6;
  const positive = (v, label, min, max) => {
    if ((typeof v === 'string' && !v.trim()) || v === null || v === undefined || !Number.isFinite(n(v)) || n(v) < min || n(v) > max)
      throw new Error(`${label}: Wert zwischen ${min} und ${max} eingeben.`);
    return n(v);
  };
  function validate(p) {
    if (p.billing !== undefined && !['FA','FaR'].includes(p.billing)) throw new Error('Abrechnungsart der Position ist ungültig.');
    positive(p.length, 'Länge (cm)', .1, 10000);
    positive(p.width, 'Breite (cm)', .1, 1000);
    positive(p.plate_thickness, 'Plattenstärke (cm)', 0, 100);
    positive(p.foam_height, 'Schaumhöhe (cm)', 0, 200);
    positive(p.allowance, 'Stoffzugabe je Seite (cm)', freeEdge(p)?0:1, 10);
    if(p.r1){
      if(!Object.hasOwn(labels,p.execution)||!p.rules?.includes(letter(p)))throw Error('Art oder Ausführung nicht freigegeben.');
      if(p.backrest){
        positive(p.top_cm,'Formschaum oben',.01,99.99);
        positive(p.bottom_cm,'Formschaum unten',.01,99.99);
        if(!p.rules.includes('H')||n(p.foam_height)!==height(p))throw Error('Formschaum prüfen.');
      }
      if(zipped(p)){
        if(!['4','6'].includes(p.zip_mm)||!axes.includes(p.zip_side))throw Error('Reißverschluss und Seite auswählen.');
      }else if(p.zip_mm||p.zip_side)throw Error('Reißverschluss nicht zulässig.');
      if(!hasPlate(p)&&(n(p.plate_thickness)||p.plate_mode!=='existing')||
         p.execution==='K'&&(n(p.foam_height)||p.foam_mode!=='existing'||p.backrest)||
         freeEdge(p)&&n(p.allowance)||p.nose&&(!p.rules.includes('G')||zipped(p))||forbidden(p))
        throw Error('Maße passen nicht zur Ausführung. Polsternasen und Material prüfen.');
    }
    positive(p.quantity, 'Anzahl', 1, 1000);
    if (!Number.isInteger(n(p.quantity))) throw new Error('Anzahl muss eine ganze Zahl sein.');
    if (!['new', 'existing'].includes(p.plate_mode) || !['new', 'existing'].includes(p.foam_mode)) throw new Error('Materialzustand fehlt.');
    if (!p.fabric || !['new', 'provided'].includes(p.fabric.mode)) throw new Error('Stoffzustand fehlt.');
    if (!needsFabric(p)) positive(p.fabric.width, 'Stoffbreite (cm)', .1, 1000);
    positive(p.fabric.rapport_kett, 'Rapport Kett (cm)', 0, 10000);
    positive(p.fabric.rapport_schuss, 'Rapport Schuss (cm)', 0, 10000);
    if (p.fabric.mode === 'new' && p.fabric.price_lfm !== null && p.fabric.price_lfm !== '' && p.fabric.price_lfm !== undefined) positive(p.fabric.price_lfm, 'Testpreis EUR/lfm', 0, 1000000);
    if (p.fabric.mode === 'provided') {
      if (!String(p.fabric.provided_ref || '').trim()) throw new Error('Bezeichnung der bereitgestellten Stoffbahn fehlt.');
      positive(p.fabric.available_length, 'Verfügbare Stofflänge (cm)', .1, 100000);
    }
    for (const key of ['labor_hours', 'foam_manual', 'plate_manual']) if (p[key] !== null && p[key] !== '' && p[key] !== undefined) positive(p[key], key === 'labor_hours' ? 'Arbeitszeit (h)' : 'Manueller Betrag (EUR)', 0, 1000000);
    return p;
  }
  const labels={glatt:'Glatt',B:'Boden mit Abnaht',C:'Seitlich Boden',D:'Hinten Boden',E:'Lose',F:'Hinten und vorne bezogen',K:'Kissen'};
  const letter=p=>p.execution==='glatt'?'A':p.execution;
  const zipped=p=>p.r1&&['E','K'].includes(p.execution);
  const freeEdge=p=>zipped(p)&&!p.backrest;
  const hasPlate=p=>!p.r1||!zipped(p)&&p.rules.includes('I');
  const cloth=p=>p.r1&&p.backrest?'C':p.execution;
  const fixed=p=>p.r1&&['C','D'].includes(cloth(p));
  const needsStrips=p=>fixed(p)||p.r1&&p.execution==='B';
  const forbidden=p=>p.r1&&((p.execution==='B'&&(p.nose_width||p.nose_width_cm||secondNose(p)))||(cloth(p)==='C'&&p.nose_width2_cm)||(cloth(p)==='D'&&p.nose_length2_cm));
  const height=p=>p.r1&&p.backrest?Math.max(n(p.top_cm),n(p.bottom_cm)):n(p.foam_height);
  const axes=['length','width'];
  const extra=(p,k)=>p.nose&&p['nose_'+k]?n(p['nose_'+k+'_cm']||0)+(p.r1?n(p['nose_'+k+'2_cm']||0):0):0;
  const secondNose=p=>['nose_length2_cm','nose_width2_cm'].some(k=>String(p[k]??'').trim()!=='');
  function missing(p){
    if(p.r1){
      if(forbidden(p))return 'Polsternase an der Streifenkante nicht zulässig';
      if(!Object.hasOwn(labels,p.execution))return 'Ausführung · Berechnung offen';
      if(axes.some(k=>p['nose_'+k+'2_cm']&&!(n(p['nose_'+k+'2_cm'])>0)))return 'Weitere Polsternase · Maß prüfen';
    }else if(secondNose(p))return 'Weitere Polsternasen · Berechnung offen';
    if(!p.nose)return '';
    const selected=axes.filter(k=>p['nose_'+k]);
    if(!selected.length)return 'Polsternase · Lage fehlt';
    const open=selected.filter(k=>!(n(p['nose_'+k+'_cm'])>0));
    return open.length?'Polsternase · Maß fehlt für '+open.map(k=>k==='length'?'Länge':'Breite').join(' und '):'';
  }
  function size(p){
    return {length:rounded(n(p.length)+extra(p,'length')),width:rounded(n(p.width)+extra(p,'width'))};
  }
  const patterned=f=>n(f.rapport_kett)>0||n(f.rapport_schuss)>0;
  function cut(p,rotated=false) {
    if(p.r1){
      const error=missing(p);if(error)throw Error(error);
      const m=size(p),h=height(p),a=n(p.allowance),t=n(p.plate_thickness),margin=h+a+t,seam=1.5;
      let w=m.width+2*margin,l=m.length+2*margin,strip,strips;
      switch(cloth(p)){
        case 'B': {
          const L=n(p.length),W=n(p.width),edge=margin+seam;
          w=W+2*seam;l=L+2*seam;
          const band=(length,width,role)=>({length:rounded(length+2*seam),width:rounded(width),role});
          strips=p.nose?[band(L+2*W,edge,'Drei Seiten'),band(L,edge+extra(p,'length'),'Nasenstreifen')]:
                         [band(2*(L+W),2*edge,'Umlaufend')];
          break;
        }
        case 'C':case 'D':
          w=m.width+margin+seam+(p.backrest?Math.min(n(p.top_cm),n(p.bottom_cm)):0);
          strip={width:rounded(margin+seam),length:rounded(n(cloth(p)==='D'?p.length:p.width)+2*a)};
          break;
        case 'F': w+=n(p.width);l+=n(p.length);break;
        case 'E':case 'K': w=2*m.width+2*h+2*seam;l=m.length+h+2*seam;break;
      }
      const cross=n(rotated?p.fabric.rapport_kett:p.fabric.rapport_schuss)||0;
      const along=n(rotated?p.fabric.rapport_schuss:p.fabric.rapport_kett)||0;
      const rawWidth=rounded(rotated?l:w),rawLength=rounded(rotated?w:l);
      const width=cross>0?rounded(Math.ceil((rawWidth-EPS)/cross)*cross):rawWidth;
      return {width,length:rounded(rawLength+along),rawWidth,rawLength,margin,strip,strips:strips||(strip?[strip]:[]),cross,along};
    }
    if(secondNose(p))throw Error(missing(p));
    const margin = n(p.foam_height) + n(p.plate_thickness) + n(p.allowance);
    const m=size(p);
    return {width: rounded(m.width + 2 * margin+n(p.fabric.rapport_schuss||0)), length: rounded(m.length + 2 * margin+n(p.fabric.rapport_kett||0)), margin};
  }
  function needsFabric(p) {
    return p.fabric.mode === 'new' && p.fabric.id === '';
  }
  function fabricKey(f) {
    return JSON.stringify([f.mode, f.mode === 'provided' ? (f.roll_id&&!f.roll_id.startsWith('provided:')?f.roll_id:f.provided_ref.trim()) : f.id, f.name, n(f.width), f.pattern_status==='unknown'?'unknown':(f.source_kett>0||f.source_schuss>0||!!f.patterned), n(f.rapport_kett), n(f.rapport_schuss), f.price_lfm === null || f.price_lfm === '' ? null : n(f.price_lfm), f.mode === 'provided' ? n(f.available_length) : null]);
  }
  function orderedFabrics(o,previous=o){
    const keys=new Set([...Object.keys(o.cut_choices||{}),...Object.keys(o.fabric_overrides||{})]);
    const groups=groupFabrics(o.items,keys);
    const order=previous?.fabric_order??(previous&&previous!==o?orderedFabrics(previous).map(fabricIdentity):[]);
    const rank=new Map(order.map((k,i)=>[k,i]));
    return groups.sort((a,b)=>(rank.get(fabricIdentity(a))??Infinity)-(rank.get(fabricIdentity(b))??Infinity));
  }
  function fabricIdentity(g){
    const f=g.fabric;
    return JSON.stringify([f.mode,f.mode==='provided'?f.roll_id||f.id||f.provided_ref:f.id||f.name]);
  }
  function groupFabrics(items, savedKeys = new Set()) {
    items = items.filter(p => !needsFabric(p));
    const groups = new Map();
    const physical = key => {
      const identity = JSON.parse(key);
      identity.splice(4, 3);
      return JSON.stringify(identity);
    };
    const separate = new Set();
    // Keep existing per-group saved lengths and choices for purchased fabrics.
    for (const p of items) {
      const key = fabricKey(p.fabric);
      if (p.fabric.mode === 'new' && savedKeys.has(key)) separate.add(physical(key));
    }
    for (const p of items) {
      const key = fabricKey(p.fabric);
      // Keep historical keys for uniform groups; the plan key separately tracks each repeat.
      const pooled = physical(key);
      const physicalKey = separate.has(pooled) ? key : pooled;
      if (!groups.has(physicalKey)) groups.set(physicalKey, {key, fabric:p.fabric, items:[]});
      const group = groups.get(physicalKey);
      if (group.key !== key) group.key = physicalKey;
      group.items.push(p);
    }
    const result = [...groups.values()];
    const supplied = new Map();
    for (const g of result.filter(g=>g.fabric.mode==='provided')) {
      const ref = g.fabric.roll_id||(g.fabric.id?.startsWith('provided:')?g.fabric.id:g.fabric.provided_ref.trim());
      if (!supplied.has(ref)) supplied.set(ref, []);
      supplied.get(ref).push(g);
    }
    for (const list of supplied.values()) if (list.length>1) for (const g of list) g.supply_conflict=true;
    return result;
  }
  function summary(items) {
    const groups = new Map();
    for (const p of items) {
      const key = JSON.stringify([p.area_id, p.execution,p.keder,p.zip_side,p.zip_mm, p.position_services?.version, p.position_services?.indices, p.position_services?.free, !!p.nose,p.nose_length,p.nose_width,p.nose_length_cm,p.nose_width_cm,p.nose_length2_cm||null,p.nose_width2_cm||null,!!p.backrest,p.top_cm,p.bottom_cm, Object.entries(p.fabric).sort(),p.work, p.label, p.remark, p.length, p.width, p.plate_thickness, p.plate_mode, p.foam_mode, p.foam_height, p.foam_kind, p.foam_article, p.allowance, p.allow_rotation, fabricKey(p.fabric), p.billing, p.entered_hours,p.labor_hours, p.foam_manual, p.plate_manual]);
      if (!groups.has(key)) groups.set(key, {position: p, quantity: 0, steps: []});
      const g = groups.get(key);
      g.quantity += n(p.quantity); g.steps.push(p.seq);
    }
    return [...groups.values()];
  }
  function planFabric(group) {
    const r=solveVariants(group);
    return r.variants[0]||{status:r.status,message:r.message,rows:[],length:null};
  }
  function orientations(p,c,forced){
    const plain={width:c.width,length:c.length,rotated:false};
    if(fixed(p))return [plain];
    const other=p.r1?cut(p,true):null;
    const rotated={width:other?.width??c.length,length:other?.length??c.width,rotated:true};
    if(forced===true)return [rotated];
    return forced===false||!p.allow_rotation||c.width===c.length?[plain]:[plain,rotated];
  }
  function initialPlan(group,forced) {
    const fabric = group.fabric;
    if (group.supply_conflict) return {status:'supply',message:'Die gleiche bereitgestellte Stoffbahn besitzt widersprüchliche Bahndaten (z. B. Breite oder verfügbare Länge). Die verfügbaren Mengen werden nicht mehrfach verplant. Angaben zuerst vereinheitlichen.',rows:[],length:null};
    const pieces = [];
    for (const p of group.items) {
      validate(p);
      const c = cut(p);
      const options=orientations(p,c,forced);
      const allowed = options.filter(o => o.width <= n(fabric.width) + EPS);
      if (!allowed.length) return {status: 'width', message: `Position ${p.seq}: Schnitt ${c.length} × ${c.width} cm passt mit der erlaubten Ausrichtung nicht in ${fabric.width} cm Stoffbreite.`, rows: [], length: null};
      for (let i = 0; i < n(p.quantity); i++) pieces.push({position: p, occurrence: i, options: allowed, area: c.width * c.length});
    }
    if (!pieces.length) return {status: 'empty', message: 'Keine Schnittteile vorhanden.', rows: [], length: 0};
    if (pieces.length > 2000) return {status: 'limit', message: 'Mehr als 2.000 Teile: Planung in kleinere Aufträge aufteilen.', rows: [], length: null};
    let best;
    const comparators = [
      (a,b) => b.area-a.area,
      (a,b) => Math.max(...b.options.map(o=>o.length))-Math.max(...a.options.map(o=>o.length)),
      (a,b) => Math.max(...b.options.map(o=>o.width))-Math.max(...a.options.map(o=>o.width))
    ];
    for (const compare of comparators) for (const policy of ['original','short']) {
      const rows = [];
      for (const piece of [...pieces].sort(compare)) {
        let chosen;
        for (let ri = 0; ri < rows.length; ri++) for (const option of piece.options) {
          const row = rows[ri];
          if (row.used + option.width > n(fabric.width) + EPS) continue;
          const score = [Math.max(row.height, option.length)-row.height, n(fabric.width)-row.used-option.width, option.rotated ? 1:0];
          if (!chosen || less(score, chosen.score)) chosen = {ri, option, score};
        }
        if (!chosen) {
          const option = [...piece.options].sort((a,b)=> policy === 'original' ? (Number(a.rotated)-Number(b.rotated) || a.length-b.length) : (a.length-b.length || a.width-b.width))[0];
          rows.push({used: 0, height: 0, pieces: []});
          chosen = {ri: rows.length-1, option};
        }
        const row = rows[chosen.ri];
        row.pieces.push({...chosen.option, x: rounded(row.used), y: 0, position: piece.position, occurrence: piece.occurrence});
        row.used = rounded(row.used + chosen.option.width); row.height = Math.max(row.height, chosen.option.length);
      }
      let y = 0;
      for (const row of rows) { row.y = y; y = rounded(y + row.height); }
      const candidate = {status: 'ok', rows, length: y, message: 'Reihenweise Heuristik; keine nachgewiesene globale Optimallösung.'};
      if (!best || candidate.length < best.length - EPS) best = candidate;
    }
    assertPlan(best, n(fabric.width));
    return best;
  }
  function less(a,b) { for (let i=0;i<a.length;i++) { if (Math.abs(a[i]-b[i])>EPS) return a[i]<b[i]; } return false; }
  function assertPlan(plan, width) {
    let length = 0;
    for (const row of plan.rows) {
      for (let i=0;i<row.pieces.length;i++) {
        const a=row.pieces[i];
        if (a.x < -EPS || a.x+a.width > width+EPS || a.y < -EPS || a.y+a.length > row.height+EPS) throw new Error('Interner Geometriefehler: Teil außerhalb der Bahn.');
        for (const b of row.pieces.slice(i+1)) if (a.x < b.x+b.width-EPS && b.x < a.x+a.width-EPS && a.y < b.y+b.length-EPS && b.y < a.y+a.length-EPS) throw new Error('Interner Geometriefehler: Überlappung.');
      }
      length = rounded(length + row.height);
    }
    if (Math.abs(length-plan.length)>EPS) throw new Error('Interner Längenfehler.');
    return true;
  }
  function pages(plan) {
    const out=[],groups=new Map();
    for(const row of plan.rows){
      const key=JSON.stringify([row.height,row.pieces.map(p=>[p.x,p.y,p.width,p.length,!!p.rotated,p.position.plate_thickness,p.position.foam_height,p.position.allowance,p.position.length,p.position.width,
        size(p.position),p.position.fabric.rapport_kett,p.position.fabric.rapport_schuss,
        !!p.position.backrest,p.position.top_cm,p.position.bottom_cm,p.position.execution,p.role,!!p.strip,p.position.seq]).sort()]);
      if(!groups.has(key)){const page={key,row,repetitions:0,originalPieces:[]};groups.set(key,page);out.push(page);}
      const page=groups.get(key);page.repetitions++;page.originalPieces.push(...row.pieces);
    }
    return out;
  }
  // Search actual free rectangles, always subtract a cut from every overlapping
  // rectangle. Try several orientations and orders, never extend the roll.
  function placeStrips(plan,W,H){
    const decks=plan.rows.flatMap(row=>row.pieces.map(p=>({...p,y:rounded(p.y+row.y)})));
    const need=decks.filter(d=>needsStrips(d.position)).flatMap(d=>cut(d.position).strips.map(s=>({...s,position:d.position,occurrence:d.occurrence,strip:true})));
    if(!need.length)return {};
    let cost=0,free=[{x:0,y:0,w:W,h:H}];
    function occupy(p){
      const next=[],px=rounded(p.x+p.width),py=rounded(p.y+p.length);
      for(const r of free){
        const rx=rounded(r.x+r.w),ry=rounded(r.y+r.h);
        if(p.x>=rx-EPS||px<=r.x+EPS||p.y>=ry-EPS||py<=r.y+EPS){next.push(r);continue;}
        if(p.x>r.x+EPS)next.push({...r,w:rounded(p.x-r.x)});
        if(px<rx-EPS)next.push({...r,x:px,w:rounded(rx-px)});
        if(p.y>r.y+EPS)next.push({...r,h:rounded(p.y-r.y)});
        if(py<ry-EPS)next.push({...r,y:py,h:rounded(ry-py)});
      }
      cost+=next.length**2;
      if(cost>8e6)return false;
      free=next.filter((r,i)=>!next.some((s,j)=>i!==j&&(j<i||s.w*s.h>r.w*r.h+EPS)&&r.x>=s.x-EPS&&r.y>=s.y-EPS&&r.x+r.w<=s.x+s.w+EPS&&r.y+r.h<=s.y+s.h+EPS));
      return true;
    }
    const fail={stripError:'Bodenstreifen nicht vollständig platzierbar. Reserve erhöhen oder andere Variante wählen.'};
    for(const d of decks)if(!occupy(d))return fail;
    const start=free;
    for(let policy=0;policy<6;policy++){
      free=start;
      const strips=[];
      const order=[...need].sort((a,b)=>policy<3?b.length-a.length||b.width-a.width:b.width-a.width||b.length-a.length);
      for(const s of order){
        let best;
        for(const r of free)for(const rotated of [false,true]){
          const width=rotated?s.length:s.width,length=rotated?s.width:s.length;
          if(width>r.w+EPS||length>r.h+EPS)continue;
          const score=[Math.max(plan.length,r.y+length),policy%3===0?r.y+length:policy%3===1?Math.min(r.w-width,r.h-length):Number(rotated),r.y,r.x];
          if(!best||less(score,best.score))best={score,p:{...s,x:r.x,y:r.y,rotated,width,length}};
        }
        if(!best)break;
        strips.push(best.p);
        if(!occupy(best.p))return fail;
      }
      if(strips.length!==need.length)continue;
      // Preserve all full-width section boundaries that no piece crosses.
      const all=[...decks,...strips],rows=[];
      const ends=[...new Set(all.map(p=>rounded(p.y+p.length)))].sort((a,b)=>a-b);
      let y=0;
      for(const end of ends){
        if(all.some(p=>p.y<end-EPS&&p.y+p.length>end+EPS))continue;
        const pieces=all.filter(p=>p.y>=y-EPS&&p.y<end-EPS).map(p=>({...p,y:rounded(p.y-y)}));
        rows.push({pieces,y,height:rounded(end-y),used:Math.max(...pieces.map(p=>p.x+p.width))});y=end;
      }
      // Join adjacent sections in place, before grouping equivalent repetitions.
      while(rows.length>1){
        const tail=rows.at(-1),prev=rows.at(-2);
        if(!tail.pieces.every(p=>p.strip)||prev.height+tail.height>Math.max(140,Math.min(245,W*1.65)))break;
        prev.pieces.push(...tail.pieces.map(p=>({...p,y:rounded(prev.height+p.y)})));
        prev.height=rounded(prev.height+tail.height);prev.used=Math.max(prev.used,tail.used);rows.pop();
      }
      const layout={...plan,length:y,rows};
      assertPlan(layout,W);
      return {strips,layout,remaining:rounded(H-y)};
    }
    return fail;
  }
  function quantities(group, plan, override) {
    const manual = override !== undefined && override !== null && override !== '';
    const selected = manual ? positive(override,'Verwendete Stoffmenge (lfm)',.001,1000)*100 : plan.length;
    const shortage = plan.length !== null && selected !== null && selected < plan.length-EPS;
    const available = group.fabric.mode === 'provided' ? n(group.fabric.available_length) : null;
    const exceeded = available !== null && selected !== null && selected > available+EPS;
    const reserve = selected !== null && plan.length !== null && !shortage ? rounded(selected-plan.length) : 0;
    const bands=plan.status==='ok'&&!shortage&&!exceeded&&plan.rows?.some(r=>r.pieces.some(d=>needsStrips(d.position)))?placeStrips(plan,n(group.fabric.width),rounded(selected)):{};
    return {...bands,manual, selected: selected===null?null:rounded(selected), shortage, exceeded, reserve, available, valid: plan.status==='ok' && !shortage && !exceeded && !bands.stripError};
  }
  function material(items) {
    return items.reduce((s,p)=>{
      const area=n(p.length)*n(p.width)*n(p.quantity)/10000;
      if(p.plate_mode==='new') s.plate_area+=area;
      if(p.foam_mode==='new' && (p.foam_kind==='Normal'||p.r1&&p.backrest)&&(p.r1||!secondNose(p))) s.foam_volume+=size(p).length*size(p).width*n(p.quantity)*n(p.foam_height)/1000000;
      else if(p.foam_mode==='new') s.foam_open+=n(p.quantity);
      s.pieces+=n(p.quantity); return s;
    },{plate_area:0,foam_volume:0,foam_open:0,pieces:0});
  }
  function laborTotals(items,settings,defaultBilling) {
    const groups={FA:{hours:0,amount:0,count:0},FaR:{hours:0,amount:0,count:0}};
    const rows=items.map(p=>{
      const billing=p.billing??defaultBilling;
      if(!groups[billing])throw new Error('Abrechnungsart fehlt.');
      const rate=positive(settings[billing==='FA'?'fa':'far'],'Stundensatz',0,10000);
      const hours=p.labor_hours===null||p.labor_hours===undefined||p.labor_hours===''?null:positive(p.labor_hours,'Arbeitszeit',0,1000000);
      const amount=hours===null?null:hours*rate;
      if(hours!==null){groups[billing].hours+=hours;groups[billing].amount+=amount;groups[billing].count++;}
      return {id:p.id,billing,rate,hours,amount};
    });
    return {rows,groups,total:groups.FA.amount+groups.FaR.amount};
  }
  // Deterministic bounded free-rectangle search. No kerf or unconfirmed pattern rules.
  function planKey(group) {
    return JSON.stringify([group.key,group.supply_conflict||false,group.items.map(p=>[p.id,p.quantity,p.length,p.width,p.foam_height,p.plate_thickness,p.allowance,!!p.allow_rotation,...(p.r1?['r1',p.execution,p.rules,p.top_cm,p.bottom_cm,p.nose_length2_cm,p.nose_width2_cm]:[]),...(p.nose||patterned(p.fabric)?[size(p),missing(p),p.fabric.rapport_kett,p.fabric.rapport_schuss]:[])])]);
  }
  // Explicit change only. Proposals carry no prices or extras into the saved order.
  function alter(items,changes,newId){
    return items.flatMap(p=>{
      const c=changes.find(x=>x.id===p.id);
      if(!c)return [p];
      if(c.count===n(p.quantity))return [{...p,execution:c.to}];
      const origin={id:p.id,quantity:p.quantity,seq:p.seq,...(p.split?{previous:p.split}:{})};
      const tail={...p,execution:c.to,quantity:c.count,id:newId||p.id+'-split',split:origin,seq:p.seq+1};
      delete tail.position_services;
      return [{...p,quantity:p.quantity-c.count,split:origin},tail];
    });
  }
  function solveVariants(group){
    const base=solveBase(group);
    if(!group.items.some(p=>p.r1)||group.items.some(missing)||group.supply_conflict||base.status==='incomplete')return base;
    const W=n(group.fabric.width),changes=[],partial=[];
    const candidates=group.items.filter(p=>p.r1&&!p.backrest&&['glatt','D'].includes(p.execution)&&p.rules.includes('A')&&p.rules.includes('D')&&!p.nose_length2_cm);
    const pairs=candidates.map(p=>({p,a:cut({...p,execution:'glatt'}).width,d:cut({...p,execution:'D'}).width}));
    for(const {p,a,d} of pairs){
      const count=n(p.quantity),across=Math.floor((W+EPS)/d);
      const useful=across>=2&&Math.min(count,across)>Math.floor((W+EPS)/a)&&count>=2||
        pairs.some(q=>q.p!==p&&q.a+a>W+EPS&&q.d+d<=W+EPS);
      if(p.execution==='D'||useful){
        const c={id:p.id,count,to:p.execution==='D'?'glatt':'D'};
        changes.push(c);
        if(count>1)partial.push([{...c,count:Math.min(count-1,Math.max(1,across))}]);
      }
    }
    const list=[],seen=new Set();
    function add(v,label='',proposal){
      if(!v)return;
      const key=(proposal?JSON.stringify(proposal):'')+v.canonical;
      if(seen.has(key))return;
      seen.add(key);
      list.push(proposal?{...v,id:'change-'+v.id+'-'+list.length,canonical:'change-'+list.length,proposal,label,legacyKeys:[]}:label?{...v,label}:v);
    }
    if(!changes.length)return base;
    const current=group.items.every(p=>p.execution==='glatt')?'Glatt':group.items.every(p=>p.execution==='D')?'Hinten Boden':'Wie erfasst';
    const straight=search(group,false).variants;
    const propose=cs=>{
      const changed={...group,items:alter(group.items,cs)};
      const label=cs.map(c=>'P'+group.items.find(p=>p.id===c.id).seq+' · '+c.count+' × '+labels[c.to]).join(' / ');
      const v=search(changed,false).variants[0];
      if(v)add(v,label,cs);
    };
    const forward=changes.filter(c=>c.to==='D'),reverse=changes.filter(c=>c.to==='glatt');
    if(reverse.length)propose(reverse);
    add(straight[0],current);
    if(forward.length)propose(forward);
    if(group.items.every(p=>p.allow_rotation&&!fixed(p)))add(search(group,true).variants[0],current+' 90°');
    for(const cs of partial.slice(0,8))propose(cs);
    if(changes.length>1)for(const c of changes.slice(0,8))propose([c]);
    const priority=forward.length||reverse.length?Math.min(list.length,2):0;
    for(const v of [...base.variants,...straight])add(v,current);
    return list.length?{...base,status:'ok',variants:list,priority,found:list.length}:base;
  }
  function solveBase(group) {
    const incomplete=group.items.find(missing);
    const failure=message=>({status:'incomplete',message,variants:[],operations:0,complete:false});
    if(incomplete)return failure('Position '+incomplete.seq+' · '+missing(incomplete));
    if(!group.items.some(p=>patterned(p.fabric)))return search(group);
    if(new Set(group.items.map(p=>JSON.stringify([n(p.fabric.rapport_kett),n(p.fabric.rapport_schuss)]))).size>1)
      return failure('Unterschiedliche Rapporte derselben Bahn. Kett und Schuss der Positionen prüfen.');
    const both=group.items.every(p=>p.allow_rotation&&!fixed(p));
    const runs=both?[search(group,false),search(group,true)]:[search(group,false)];
    const variants=runs.flatMap(r=>r.variants).sort((a,b)=>a.length-b.length||b.aligned-a.aligned);
    if(!variants.length)return failure('Keine gemeinsame Ausrichtung möglich. '+runs[0].message+(both?' Auch gedreht nicht möglich.':' Drehung ist nicht für alle Teile erlaubt.'));
    // Reorder only after both searches. Never renumber stored geometry keys.
    const rotated=v=>v.rows[0].pieces[0].rotated;
    const straight=variants.findIndex(v=>!rotated(v));
    const preferStraight=both&&rotated(variants[0])&&straight>0;
    if(preferStraight)variants.splice(1,0,variants.splice(straight,1)[0]);
    const orientationNote=straight<0?'Ungedreht ist keine gemeinsame Lage möglich. Bitte die Stoffbreite prüfen.':
      !both&&group.items.some(p=>p.allow_rotation)?'Nur ungedreht möglich. Die Drehung ist nicht für alle Positionen freigegeben.':'';
    for(const v of variants){
      if(both){v.optimal=false;v.proof='';}
      v.message='Gemeinsame Ausrichtung '+(v.rows[0].pieces[0].rotated?'90°':'0°')+ (group.items.some(p=>p.r1)?' · Muster am Werktisch ausrichten.':' · Rapport einmal je Teil enthalten. Musterübergänge manuell ausrichten.');
    }
    const sum=k=>runs.reduce((a,r)=>a+(r[k]||0),0);
    return {...runs.find(r=>r.status==='ok'),preferStraight,orientationNote,found:variants.length,operations:sum('operations'),attempts:sum('attempts'),budget:sum('budget'),aborted:runs.some(r=>r.aborted),variants};
  }
  function search(group,forced){
    const fallback=initialPlan(group,forced);
    if(fallback.status!=='ok')return {status:fallback.status,message:fallback.message,variants:[],operations:0,complete:false};
    const W=n(group.fabric.width), parts=[];
    for(const p of group.items){const c=cut(p);const opts=orientations(p,c,forced);for(let i=0;i<p.quantity;i++)parts.push({position:p,occurrence:i,options:opts.filter(o=>o.width<=W+EPS),area:c.width*c.length});}
    const variants=new Map();let ops=0,attempts=0,aborted=false;
    const budget=parts.length<=50?900000:parts.length<=300?600000:350000;
    const tick=()=>{if(++ops>budget)throw 'budget';};
    const canonical=plan=>{
      // Equal physical parts are exchangeable. Also identify horizontal mirror images.
      const tuple=(p,row,mirror)=>[rounded(mirror?W-p.x-p.width:p.x),rounded(row.y+p.y),p.width,p.length,n(p.position.foam_height),n(p.position.plate_thickness),n(p.position.allowance)];
      const layout=mirror=>JSON.stringify(plan.rows.flatMap(row=>row.pieces.map(p=>tuple(p,row,mirror))).sort((a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;}));
      const a=layout(false),b=layout(true);return a<b?a:b;
    };
    const seenLegacy = new Set();
    function add(plan){
      assertPlan(plan,W);
      const legacy=canonical(plan);const firstLegacy=!seenLegacy.has(legacy);seenLegacy.add(legacy);
      const sectionKey=row=>JSON.stringify([row.height,row.pieces.map(p=>[p.position.id,p.rotated,p.x,p.y,p.width,p.length]).sort()]);
      const key=JSON.stringify(plan.rows.map(sectionKey).sort());
      const existing=variants.get(key);
      if(existing){if(firstLegacy)existing.legacyKeys.push(legacy);return;}
      const representative=new Map();
      for(const row of plan.rows){const k=sectionKey(row);if(!representative.has(k))representative.set(k,[]);representative.get(k).push(row);}
      plan.rows=[...representative.values()].flat();let y=0;
      for(const row of plan.rows){row.y=y;y=rounded(y+row.height);}
      let h1=2166136261,h2=5381;
      for(const char of key){h1=Math.imul(h1^char.charCodeAt(0),16777619);h2=Math.imul(h2,33)^char.charCodeAt(0);}
      plan.id=(h1>>>0).toString(16)+'-'+(h2>>>0).toString(16);plan.canonical=key;plan.legacyKeys=firstLegacy?[legacy]:[];variants.set(key,plan);
    }
    add(fallback);
    function rowsFrom(placed){
      const ends=[...new Set([0,...placed.map(p=>rounded(p.y+p.length))])].sort((a,b)=>a-b);
      const cuts=ends.filter(y=>!placed.some(p=>p.y<y-EPS&&p.y+p.length>y+EPS));
      const rows=[];for(let i=1;i<cuts.length;i++){const y=cuts[i-1],height=rounded(cuts[i]-y);const pieces=placed.filter(p=>p.y>=y-EPS&&p.y<cuts[i]-EPS).map(p=>({...p,y:rounded(p.y-y)})).sort((a,b)=>a.y-b.y||a.x-b.x);rows.push({y,height,used:Math.max(0,...pieces.map(p=>p.x+p.width)),pieces});}
      return {status:'ok',rows,length:cuts.at(-1),message:'Begrenzte Flächensuche; keine vollständige Aufzählung aller Anordnungen.'};
    }
    function pack(order,policy){
      // The sum of permitted heights is a safe upper bound for an initial bin.
      const H=rounded(parts.reduce((s,p)=>s+Math.max(...p.options.map(o=>o.length)),0));
      let free=[{x:0,y:0,w:W,h:H}],placed=[],height=0;
      for(const part of order){let best;
        for(const r of free)for(const o of part.options){tick();if(o.width>r.w+EPS||o.length>r.h+EPS)continue;
          const end=rounded(r.y+o.length),grow=Math.max(height,end);
          const score=policy===0?[grow,r.y,r.x,Number(o.rotated)]:policy===1?[r.y,r.x,Number(o.rotated),grow]:policy===2?[grow,Math.min(r.w-o.width,r.h-o.length),r.y,r.x]:[grow,r.w-o.width,r.y,Number(o.rotated),r.x];
          if(!best||less(score,best.score))best={r,o,score};
        }
        if(!best)return;const p={...best.o,x:best.r.x,y:best.r.y,position:part.position,occurrence:part.occurrence};placed.push(p);height=Math.max(height,p.y+p.length);
        const next=[];for(const r of free){tick();const rx=r.x+r.w,ry=r.y+r.h,px=p.x+p.width,py=p.y+p.length;
          if(p.x>=rx-EPS||px<=r.x+EPS||p.y>=ry-EPS||py<=r.y+EPS){next.push(r);continue;}
          if(p.x>r.x+EPS)next.push({x:r.x,y:r.y,w:rounded(p.x-r.x),h:r.h});
          if(px<rx-EPS)next.push({x:rounded(px),y:r.y,w:rounded(rx-px),h:r.h});
          if(p.y>r.y+EPS)next.push({x:r.x,y:r.y,w:r.w,h:rounded(p.y-r.y)});
          if(py<ry-EPS)next.push({x:r.x,y:rounded(py),w:r.w,h:rounded(ry-py)});
        }
        // Overlapping maximal free rectangles are intentional; occupied regions
        // are removed from ALL free rectangles at every placement.
        free=next.filter((r,i)=>!next.some((s,j)=>{tick();return i!==j&&(j<i||s.w*s.h>r.w*r.h+EPS)&&r.x>=s.x-EPS&&r.y>=s.y-EPS&&r.x+r.w<=s.x+s.w+EPS&&r.y+r.h<=s.y+s.h+EPS;}));
      }
      return rowsFrom(placed);
    }
    // Compare a cutting sequence with straight crosscuts between complete bands.
    // Shorter pieces may leave space so the following band starts on one line.
    for(const order of [parts,[...parts].sort((a,b)=>b.options[0].length-a.options[0].length)]){
      let x=0,y=0,bandHeight=0;
      const placed=[];
      for(const part of order){
        const option=part.options[0];
        if(x+option.width>W+EPS){y=rounded(y+bandHeight);x=0;bandHeight=0;}
        placed.push({...option,x,y,position:part.position,occurrence:part.occurrence});
        x=rounded(x+option.width);
        bandHeight=Math.max(bandHeight,option.length);
      }
      add(rowsFrom(placed));
    }

    const sorts=[(a,b)=>b.area-a.area,(a,b)=>Math.max(...b.options.map(o=>o.length))-Math.max(...a.options.map(o=>o.length)),(a,b)=>Math.min(...b.options.map(o=>o.width))-Math.min(...a.options.map(o=>o.width)),(a,b)=>a.area-b.area,()=>0];
    try{
      for(let iteration=0;iteration<44;iteration++){
        const order=[...parts];if(iteration<20)order.sort(sorts[Math.floor(iteration/4)]);else{let seed=iteration*2654435761;for(let i=order.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=seed%(i+1);[order[i],order[j]]=[order[j],order[i]];}}
        const p=pack(order,iteration%4);attempts++;if(p)add(p);
      }
    }catch(e){if(e!=='budget')throw e;aborted=true;}
    for(const plan of variants.values()){
      const starts=new Map();let aligned=0;
      for(const row of plan.rows)for(const piece of row.pieces){
        const key=JSON.stringify([rounded(row.y+piece.y),piece.length]);
        if(starts.has(key))aligned++;
        starts.set(key,true);
      }
      plan.aligned=aligned;
    }
    const sorted=[...variants.values()].sort((a,b)=>a.length-b.length||b.aligned-a.aligned);
    // Exact lower-bound equality is a proof even without exhaustive enumeration.
    // Decimal cm values are rounded to micrometres by cut(); compare integers.
    const I=v=>BigInt(Math.round(v*1e6));
    const area=parts.reduce((s,p)=>s+I(p.options[0].width)*I(p.options[0].length),0n);
    const wide=parts.filter(p=>p.options.every(o=>I(o.width)*2n>I(W))).reduce((s,p)=>s+I(Math.min(...p.options.map(o=>o.length))),0n);
    const tallest=parts.reduce((s,p)=>{const h=I(Math.min(...p.options.map(o=>o.length)));return h>s?h:s;},0n);
    for(const p of sorted){const h=I(p.length);p.proof=area===I(W)*h?'Flächenuntergrenze erreicht: Schnittfläche entspricht der gesamten Bahnfläche.':wide===h?'Untergrenze erreicht: Teile mit jeder erlaubten Breite über halber Bahnbreite müssen hintereinander liegen.':tallest===h?'Untergrenze der größten erforderlichen Teilehöhe erreicht.':'';p.optimal=!!p.proof;p.message=p.optimal?'Optimal · '+p.proof:'Beste gefundene Variante · begrenzte Suche, globale Optimalität nicht nachgewiesen.';}
    return {status:'ok',variants:sorted,found:sorted.length,operations:ops,attempts,budget,aborted,complete:false,message:'Nur die Reihenfolge gleichwertiger vollständiger Abschnitte wird zusammengefasst. Kein Nachweis der vollständigen Variantenanzahl.'};
  }


  return {labels,orderedFabrics,fabricIdentity,needsStrips,letter,hasPlate,freeEdge,zipped,cloth,fixed,height,alter,size,missing,secondNose,patterned,needsFabric,solveVariants,planKey,n,rounded,validate,cut,fabricKey,groupFabrics,summary,planFabric,pages,quantities,material,assertPlan,laborTotals};
})();
