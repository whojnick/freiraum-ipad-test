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
    positive(p.allowance, 'Stoffzugabe je Seite (cm)', 1, 10);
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
  const axes=['length','width'];
  const extra=(p,k)=>p.nose&&p['nose_'+k]?n(p['nose_'+k+'_cm']||0):0;
  function missing(p){
    if(!p.nose)return '';
    const selected=axes.filter(k=>p['nose_'+k]);
    if(!selected.length)return 'Polsternase · Lage fehlt';
    const open=selected.filter(k=>!(extra(p,k)>0));
    return open.length?'Polsternase · Maß fehlt für '+open.map(k=>k==='length'?'Länge':'Breite').join(' und '):'';
  }
  function size(p){
    return {length:rounded(n(p.length)+extra(p,'length')),width:rounded(n(p.width)+extra(p,'width'))};
  }
  const patterned=f=>n(f.rapport_kett)>0||n(f.rapport_schuss)>0;
  function cut(p) {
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
      const key = JSON.stringify([p.area_id, p.execution, p.position_services?.version, p.position_services?.indices, p.position_services?.free, !!p.nose,p.nose_length,p.nose_width,p.nose_length_cm,p.nose_width_cm,!!p.backrest,p.top_cm,p.bottom_cm, Object.entries(p.fabric).sort(),p.work, p.label, p.remark, p.length, p.width, p.plate_thickness, p.plate_mode, p.foam_mode, p.foam_height, p.foam_kind, p.foam_article, p.allowance, p.allow_rotation, fabricKey(p.fabric), p.billing, p.entered_hours,p.labor_hours, p.foam_manual, p.plate_manual]);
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
    const rotated={width:c.length,length:c.width,rotated:true};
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
        !!p.position.backrest,p.position.top_cm,p.position.bottom_cm]).sort()]);
      if(!groups.has(key)){const page={key,row,repetitions:0,originalPieces:[]};groups.set(key,page);out.push(page);}
      const page=groups.get(key);page.repetitions++;page.originalPieces.push(...row.pieces);
    }
    return out;
  }
  function quantities(group, plan, override) {
    const manual = override !== undefined && override !== null && override !== '';
    const selected = manual ? positive(override,'Verwendete Stoffmenge (lfm)',.001,1000)*100 : plan.length;
    const shortage = plan.length !== null && selected !== null && selected < plan.length-EPS;
    const available = group.fabric.mode === 'provided' ? n(group.fabric.available_length) : null;
    const exceeded = available !== null && selected !== null && selected > available+EPS;
    const reserve = selected !== null && plan.length !== null && !shortage ? rounded(selected-plan.length) : 0;
    return {manual, selected: selected===null?null:rounded(selected), shortage, exceeded, reserve, available, valid: plan.status==='ok' && !shortage && !exceeded};
  }
  function material(items) {
    return items.reduce((s,p)=>{
      const area=n(p.length)*n(p.width)*n(p.quantity)/10000;
      if(p.plate_mode==='new') s.plate_area+=area;
      if(p.foam_mode==='new' && p.foam_kind==='Normal') s.foam_volume+=size(p).length*size(p).width*n(p.quantity)*n(p.foam_height)/1000000;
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
    return JSON.stringify([group.key,group.supply_conflict||false,group.items.map(p=>[p.id,p.quantity,p.length,p.width,p.foam_height,p.plate_thickness,p.allowance,!!p.allow_rotation,...(p.nose||patterned(p.fabric)?[size(p),missing(p),p.fabric.rapport_kett,p.fabric.rapport_schuss]:[])])]);
  }
  function solveVariants(group) {
    const incomplete=group.items.find(missing);
    const failure=message=>({status:'incomplete',message,variants:[],operations:0,complete:false});
    if(incomplete)return failure('Position '+incomplete.seq+' · '+missing(incomplete));
    if(!group.items.some(p=>patterned(p.fabric)))return search(group);
    if(new Set(group.items.map(p=>JSON.stringify([n(p.fabric.rapport_kett),n(p.fabric.rapport_schuss)]))).size>1)
      return failure('Unterschiedliche Rapporte derselben Bahn. Kett und Schuss der Positionen prüfen.');
    const both=group.items.every(p=>p.allow_rotation);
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
      v.message='Gemeinsame Ausrichtung '+(v.rows[0].pieces[0].rotated?'90°':'0°')+' · Rapport einmal je Teil enthalten. Musterübergänge manuell ausrichten.';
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


  return {size,missing,patterned,needsFabric,solveVariants,planKey,n,rounded,validate,cut,fabricKey,groupFabrics,summary,planFabric,pages,quantities,material,assertPlan,laborTotals};
})();
