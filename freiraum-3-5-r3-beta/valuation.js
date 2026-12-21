'use strict';
// Exact nonnegative decimal fractions. Round only when an area is booked.
function fraction(n, d=1n) {
  let a=n,b=d;
  while(b){const remainder=a%b;a=b;b=remainder;}
  return {n:n/a,d:d/a};
}
function decimal(value) {
  const match=/^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(value??'').trim().replace(',','.'));
  if(!match || Math.abs(Number(match[3]||0))>100 || match[1].length+(match[2]||'').length>120)return null;
  const digits=BigInt(match[1]+(match[2]||''));
  const scale=(match[2]||'').length-Number(match[3]||0);
  return scale<0?fraction(digits*10n**BigInt(-scale)):fraction(digits,10n**BigInt(scale));
}
function plus(a,b){return a&&b?fraction(a.n*b.d+b.n*a.d,a.d*b.d):null;}
function times(...values){return values.reduce((a,b)=>a&&b?fraction(a.n*b.n,a.d*b.d):null,fraction(1n));}
function roundedRatio(n,d){return (2n*n+d)/(2n*d);}
function cents(v){return v===null?null:roundedRatio(100n*v.n,v.d);}
function currency(n){return n===null?null:String(n/100n)+'.'+String(n%100n).padStart(2,'0');}
function fabricValue(o){
  if(o.items.some(Freiraum.missing))return null;
  if(o.items.some(Freiraum.needsFabric))return null;
  let total=decimal(0);
  const keys=new Set([...Object.keys(o.cut_choices),...Object.keys(o.fabric_overrides)]);
  for(const g of Freiraum.groupFabrics(o.items,keys)){
    const choice=o.cut_choices[g.key],qty=decimal(o.fabric_overrides[g.key]);
    if(g.fabric.mode!=='new'||!choice||choice.input_key!==Freiraum.planKey(g)||!qty)return null;
    const layout=JSON.parse(choice.canonical);
    const length=typeof layout[0]==='string'?layout.reduce((n,row)=>n+JSON.parse(row)[0],0):Math.max(...layout.map(r=>r[1]+r[3]));
    if(!layout.length||Freiraum.rounded(Number(o.fabric_overrides[g.key])*100)<Freiraum.rounded(length))return null;
    const rates=g.items.map(p=>decimal(p.fabric.gross_vk));
    if(rates.some(r=>!r||r.n*rates[0].d!==rates[0].n*r.d))return null;
    total=plus(total,times(qty,rates[0]));
  }
  return o.items.length?total:null;
}
// Same captured work source, billing and once-per-position rule as catalog extras.
function freeRows(p,records){
 const sel=p.position_services,rows=[];
 if(!sel?.free)return rows;
 const {time,fixed}=sel.free;
 if(time){
   const rate=sourceRate(records,p.billing);
   rows.push({...time,rate,amount:times(decimal(time.value),decimal(rate)),hours:true});
 }
 if(fixed)rows.push({...fixed,rate:fixed.value,amount:decimal(fixed.value),hours:false});
 return rows;
}
function valueOrder(o,books){
  const versions=o.catalog_versions??{},work=versions.work||o.extra_work_version;
  const records=id=>books[id]?.records??[];
  const hourly=(id,billing)=>decimal(records(id).find(r=>r.sheet==='Stundensätze'&&r.name.toLowerCase()===(billing==='FA'?'facharbeiter':'facharbeiter regie'))?.value);
  const classes=records(work).filter(r=>r.sheet==='Platten').sort((a,b)=>(a.limit??Infinity)-(b.limit??Infinity));
  const expenses={Stoff:fabricValue(o),Schaum:decimal(0),Vlies:null,Arbeitszeit:decimal(0),Extras:decimal(0)};
  let fleeceArea=decimal(0);
  function extra(id,index,billing){
    const row=records(id).filter(r=>['Pauschalen','Zusätze'].includes(r.sheet))[index];
    expenses.Extras=plus(expenses.Extras,times(decimal(row?.value),row?.sheet==='Pauschalen'?hourly(id,billing):decimal(1)));
  }
  for(const p of o.items){
    const area=materialArea(p);
    if(p.foam_mode==='new'){
      const foam=records(versions.foam).find(r=>r.id===p.foam_article);
      expenses.Schaum=plus(expenses.Schaum,times(area,decimal(p.foam_height),p.foam_kind==='Normal'?decimal(foam?.raw.cmVK):null));
    }
    const group=o.work_areas.find(a=>a.id===p.area_id);
    if(!group)fleeceArea=null;
    else if(group.category==='Polsterungen')fleeceArea=plus(fleeceArea,area);
    const size=classes.find(r=>r.limit==null||Math.max(p.length,p.width)<=r.limit);
    expenses.Arbeitszeit=plus(expenses.Arbeitszeit,times(decimal(size?.value),decimal(p.quantity),hourly(work,p.billing)));
    for(const x of freeRows(p,records(p.position_services?.version)))expenses.Extras=plus(expenses.Extras,x.amount);
    for(const i of p.position_services?.indices??[])extra(p.position_services.version,i,p.billing);
  }
  for(const [set,id] of [[o.extras,versions.work],[o.extra_work_items,o.extra_work_version]]){
    for(const [i,item] of Object.entries(set??{}))if(item.selected)extra(id,i,o.billing);
  }
  expenses.Vlies=times(fleeceArea,plus(decimal(1),times(decimal(o.settings.vlies_waste),fraction(1n,100n))),decimal(books[versions.foam]?.fleece?.raw));
  const amounts=Object.entries(expenses).map(([k,v])=>[k,o.items.length||k==='Extras'?cents(v):null]);
  const result={areas:Object.fromEntries(amounts.map(([k,v])=>[k,currency(v)]))};
  if(amounts.some(([,v])=>v===null))return result;
  const gross=amounts.reduce((sum,[,v])=>sum+v,0n),discount=cents(decimal(o.discount??0));
  result.gross=currency(gross);
  if(discount===null||discount>gross)return result;
  const final=gross-discount,net=n=>roundedRatio(n*5n,6n);
  return Object.assign(result,{net_before:currency(net(gross)),net_discount:currency(net(discount)),net:currency(net(final)),tax:currency(final-net(final)),total:currency(final)});
}

// Archived valuations retain 3.5's exact verification rule. Reconcile only
// the displayed discount with the two rounded net amounts, in integer cents.
function displayTotals(o){
  const v=o.valuation;
  if(v?.net_before==null||v.net==null)return v;
  return {...v,net_discount:currency(cents(decimal(v.net_before))-cents(decimal(v.net)))};
}

function materialArea(p){
  if(Freiraum.missing(p))return null;
  const m=Freiraum.size(p);
  return times(decimal(m.length),decimal(m.width),decimal(p.quantity),fraction(1n,10000n));
}
