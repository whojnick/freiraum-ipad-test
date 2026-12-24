'use strict';
// Sketch coordinates only encode directions. Physical coordinates are integer millimetres.
const Rooms=(()=>{
 const hasFloor=o=>o.default_category==='Bodenbelag'||!!o.rooms?.length;
 const onlyFloor=o=>o.default_category==='Bodenbelag'||(hasFloor(o)&&!o.items.length);
 const fresh=(name)=>({id:uuid(),name,points:[],closed:false,doors:[]});
 const axis=(a,b)=>a.x===b.x?'y':'x';
 const ends=(r,i)=>[r.points[i],r.points[(i+1)%r.points.length]];
 const walls=r=>r.closed?r.points:r.points.slice(0,-1);
 const mm=(s,zero=false)=>{
   if(!/^\d{1,6}(?:[,.]\d{1,3})?$/.test(s.trim()))return null;
   const [m,f='']=s.trim().split(/[,.]/),n=1000*Number(m)+Number(f.padEnd(3,'0'));
   return n||zero?n:null;
 };
 const meters=v=>fmt(v/1000,3);
 // Each field is either the unmodified r3 metre text or an explicit centimetre field.
 function doorMM(d,k){
   const key=k+'Cm';
   if(!(key in d))return mm(d[k],k==='offset');
   const raw=d[key].trim();
   if(!/^\d{1,8}(?:[,.]\d)?$/.test(raw))return null;
   const [n,f='0']=raw.split(/[,.]/),v=Number(n)*10+Number(f);
   return v||k==='offset'?v:null;
 }
 // P2 is stored only when it was the input. Keep the r1 offset in sync on edits.
 function doorPosition(d,length){
   const width=doorMM(d,'width'),end='endOffset' in d;
   const entered=end?mm(d.endOffset,true):doorMM(d,'offset');
   const other=length!=null&&width!==null&&entered!==null?length-width-entered:null;
   return {width,start:end?other:entered,end:end?entered:other};
 }
 function syncDoorOffsets(r){
   for(const d of r.doors)if('endOffset' in d){
     const wall=r.points.find(p=>p.id===d.wall);
     const {start}=doorPosition(d,wall?effective(wall):null);
     delete d.offset;d.offsetCm=start===null||start<0?'':String(start/10).replace('.',',');
   }
 }
 const cmValue=(d,k)=>d[k+'Cm']??(doorMM(d,k)==null?'':String(doorMM(d,k)/10).replace('.',','));
 const effective=p=>mm(p.corrected??p.length);
 function validate(rooms){
   if(rooms===undefined)return;
   must(Array.isArray(rooms),'Raumliste ungültig.');
   const ids=new Set(),check=item=>{
     must(item&&validId(item.id)&&!ids.has(item.id),'Raum, Ecke, Objekt oder Tür ohne eindeutige Kennung.');ids.add(item.id);
   };
   for(const r of rooms){
     check(r);
     must(typeof r.name==='string'&&typeof r.closed==='boolean'&&Array.isArray(r.points)&&Array.isArray(r.doors),'Raumdaten unvollständig.');
     for(const p of r.points){
       check(p);
       if('corrected' in p)must(typeof p.corrected==='string'&&typeof p.length==='string'&&mm(p.length)&&mm(p.corrected),'Messmaß oder Korrektur ungültig.');
       must(typeof p.length==='string'&&[p.x,p.y].every(Number.isSafeInteger)&&p.x>=0&&p.x<=800&&p.y>=0&&p.y<=540,'Ungültige Skizzenkoordinaten oder Wandangaben.');
     }
     must(!shapeError(r.points,r.closed),'Ungültige Raumskizze.');
     must(r.objects===undefined||Array.isArray(r.objects),'Objektliste ungültig.');
     for(const o of r.objects||[]){
       check(o);
       if('draft' in o)must(typeof o.draft==='boolean','Objektstatus ungültig.');
       if(o.original){
         must(o.draft&&o.original.id===o.id&&!o.original.original&&!o.original.draft,'Objektentwurf ungültig.');
         validate([{...r,doors:[],objects:[o.original]}]);
       }
       if(['refX','refY','distX','distY'].some(k=>k in o)){
         must(['refX','refY','distX','distY'].every(k=>typeof o[k]==='string')&&
           ['refX','refY'].every(k=>!o[k]||walls(r).some(p=>p.id===o[k]))&&
           (!o.wall||o.wall===o.refX||o.wall===o.refY),'Ungültiger Wandbezug am Objekt.');
       }
       must(['name','length','width','wall','offset','left','top'].every(k=>typeof o[k]==='string')&&
         typeof o.vertical==='boolean'&&(!o.wall||walls(r).some(p=>p.id===o.wall)),'Objekt oder Wandbezug ungültig.');
       if('hint' in o)must(o.hint&&Number.isFinite(o.hint.x)&&Number.isFinite(o.hint.y)&&o.hint.x>=0&&o.hint.x<=800&&o.hint.y>=0&&o.hint.y<=540,'Ungültige Objektmarkierung.');
     }
     for(const d of r.doors){
       check(d);
       must(!('endOffset' in d)||typeof d.endOffset==='string','Ungültiger Türbezug.');
       must(walls(r).some(p=>p.id===d.wall)&&['left','right'].includes(d.hinge)&&['in','out'].includes(d.swing)&&
         ['width','offset'].every(k=>(k in d)!==(k+'Cm' in d)&&typeof (k in d?d[k]:d[k+'Cm'])==='string')&&Number.isFinite(d.hint)&&d.hint>=0&&d.hint<=1,'Tür oder zugehörige Wand ungültig.');
     }
   }
 }
 // Inclusive bounds reject contact at a non-adjacent corner and collinear overlaps.
 function shapeError(points,closed){
   const n=points.length,edges=[];
   if(closed&&n<4)return 'Mindestens vier Ecken einzeichnen.';
   for(let i=0;i<(closed?n:n-1);i++){
     const a=points[i],b=points[(i+1)%n];
     if((a.x===b.x)===(a.y===b.y))return 'Wand '+(i+1)+' ist schräg oder hat keine Länge.';
     const k=axis(a,b);
     if(i&&edges.at(-1).k===k||closed&&i===n-1&&edges[0].k===k)return 'Ecke '+(i&&edges.at(-1).k===k?i+1:1)+' muss rechtwinklig sein.';
     for(const [j,{a:c,b:d}] of edges.entries()){
       if(i===j+1||closed&&i===n-1&&!j)continue;
       if(['x','y'].every(t=>Math.max(Math.min(a[t],b[t]),Math.min(c[t],d[t]))<=Math.min(Math.max(a[t],b[t]),Math.max(c[t],d[t]))))
         return 'Wände '+(j+1)+' und '+(i+1)+' schneiden oder berühren sich. Bitte korrigieren.';
     }
     edges.push({a,b,k});
   }
   return '';
 }
 function signedArea2(points){
   return points.reduce((a,p,i)=>{
     const q=points[(i+1)%points.length];
     return a+BigInt(p.x)*BigInt(q.y)-BigInt(p.y)*BigInt(q.x);
   },0n);
 }
 // All geometry here is in integer millimetres. Display hints never enter these calculations.
 function containsPoint(poly,x,y){
   let inside=false;
   for(let i=0;i<poly.length;i++){
     const a=poly[i],b=poly[(i+1)%poly.length];
     if(x>=Math.min(a.x,b.x)&&x<=Math.max(a.x,b.x)&&y>=Math.min(a.y,b.y)&&y<=Math.max(a.y,b.y))return true;
     if((a.y>y)!==(b.y>y)&&a.x>x)inside=!inside;
   }
   return inside;
 }
 function fits(poly,b){
   const {x,y,X,Y}=b;
   if(x===X||y===Y){
     // Test every subsegment, including along a wall or across a concave recess.
     const k=x===X?'y':'x',u=k==='x'?x:y,v=k==='x'?X:Y;
     const cuts=[u,v,...poly.map(a=>a[k]).filter(n=>n>u&&n<v)].sort((a,b)=>a-b);
     return cuts.slice(1).every((end,i)=>{
       const c=(cuts[i]+end)/2;
       return containsPoint(poly,k==='x'?c:x,k==='y'?c:y);
     });
   }
   // A simple orthogonal polygon contains a rectangle if its centre is inside
   // and no segment of the boundary enters the open rectangle.
   return containsPoint(poly,(x+X)/2,(y+Y)/2)&&!poly.some((p,i)=>{
     const q=poly[(i+1)%poly.length];
     return Math.max(p.x,q.x)>x&&Math.min(p.x,q.x)<X&&Math.max(p.y,q.y)>y&&Math.min(p.y,q.y)<Y;
   });
 }
 function unionLength(intervals){
   let end=-Infinity,n=0;
   for(const [a,b] of intervals.sort((p,q)=>p[0]-q[0])){
     n+=Math.max(0,b-Math.max(end,a));end=Math.max(end,b);
   }
   return n;
 }
 function coveredArea(boxes){
   const xs=[...new Set(boxes.flatMap(b=>[b.x,b.X]))].sort((a,b)=>a-b);
   let area=0n;
   for(let i=1;i<xs.length;i++){
     const active=boxes.filter(b=>b.x<xs[i]&&b.X>xs[i-1]);
     area+=BigInt(xs[i]-xs[i-1])*BigInt(unionLength(active.map(b=>[b.y,b.Y])));
   }
   return area;
 }
 // Distances are entered in metres, evaluated on a normal from the actual wall in mm.
 function reference(r,s,key,id){
   const j=r.points.findIndex(p=>p.id===id);
   if(j<0||!s.valid||s.dir[j][0]===key)return null;
   const u=key==='x'?'y':'x',a=s.actual[j],b=s.actual[(j+1)%s.actual.length];
   return {key,u,j,a,b,sign:s.dir[j][1]*(key==='x'?-1:1)*(s.clockwise?1:-1)};
 }
 function measureLine(r,s,o,b,{key,u,a,b:end,sign,j}){
     const from=Math.max(Math.min(a[u],end[u]),b[u]),to=Math.min(Math.max(a[u],end[u]),b[u.toUpperCase()]);
     const id=r.points[j].id,wall=o.wall===id;
     const error='W'+(j+1)+' liegt der Kante nicht direkt gegenüber. Andere Bezugswand wählen.';
     if(to<from||to===from&&(b[u]!==b[u.toUpperCase()]||wall))return {error};
     if(wall&&(from!==b[u]||to!==b[u.toUpperCase()]))return {error:'Objekt reicht über W'+(j+1)+' hinaus oder liegt dort nur punktförmig an.'};
     const edge=b[sign>0?key:key.toUpperCase()],pos=(from+to)/2;
     const range=[a[key],edge].sort((a,b)=>a-b);
     const ray={[u]:pos,[u.toUpperCase()]:pos,[key]:range[0],[key.toUpperCase()]:range[1]};
     if(range[1]>range[0]&&!fits(s.actual,ray))return {error};
     return {j,start:{[key]:a[key],[u]:pos},end:{[key]:edge,[u]:pos},d:range[1]-range[0],key};
 }
 // The unmeasured axis follows the drag position only for drawing.
 // No derived distance is written back or included in area or trim.
 function draftGuides(r,s,o,centre,l,w){
   const b={};
   for(const key of ['x','y']){
     const K=key.toUpperCase(),size=(key==='x')!==o.vertical?l:w;
     const ref=reference(r,s,key,o['ref'+K]),d=mm(o['dist'+K],true);
     b[key]=ref&&d!==null?ref.a[key]+ref.sign*d-(ref.sign<0?size:0):Math.round(centre[key]-size/2);
     b[K]=b[key]+size;
   }
   return {b};
 }
 const pNumber=ref=>(ref.key==='x'?1:3)+(ref.sign<0?1:0);
 const decimal=(n,min=2)=>(n/1000).toLocaleString('de-AT',{minimumFractionDigits:min,maximumFractionDigits:3,useGrouping:false});
 const directions=[1,2,3,4];
 function objectSize(r,o){
   let a=mm(o.length),b=mm(o.width,true);
   if(a===null||b===null)return '';
   const vertical=!('refX' in o)&&o.wall?axis(...ends(r,r.points.findIndex(p=>p.id===o.wall)))==='y':o.vertical;
   if(vertical)[a,b]=[b,a];
   return decimal(a,1)+' × '+decimal(b,1)+' m';
 }
 // A corner must support both edges.
 function corners(r,s,o){
   if(!s.valid||!mm(o.length)||mm(o.width,true)===null)return [];
   const result=[];
   r.points.forEach((point,i)=>{
     const prev=(i+r.points.length-1)%r.points.length;
     const x=s.dir[i][0]==='x'?prev:i,y=x===i?prev:i;
     const item={...o,refX:r.points[x].id,refY:r.points[y].id,distX:'0',distY:'0'};
     const supports=mm(o.width,true)?[item.refX,item.refY]:[o.vertical?item.refX:item.refY];
     if(supports.every(wall=>!measured(r,s,{...item,wall},mm(o.length),mm(o.width,true)).error)){
       result.push({i,prev,refX:item.refX,refY:item.refY});
     }
   });
   return result;
 }
 // Typing the first 0 of e.g. 0,85 must not lock a wall input as a corner.
 const enteringDistance=new WeakSet();
 // Display-only choice of a second, non-measuring wall in a recess.
 const controlWalls=new WeakMap();
 function positionData(r,s,o,index){
   const fields=directions.map(n=>({n,K:n<3?'X':'Y',walls:[]}));
   if(!s.valid||!('refX' in o))return {fields,lines:[],corners:[]};
   const pts=geometry(r,s),scale=Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y)/s.lengths[0];
   const centre={x:((o.hint?.x??400)-pts[0].x)/scale,y:((o.hint?.y??270)-pts[0].y)/scale};
   const l=mm(o.length),w=mm(o.width,true);
   const preview=s.objects.previews.get(index);
   const b=preview?.b||(l&&w!==null?draftGuides(r,s,o,centre,l,w).b:null);
   const valid=!!preview?.lines,inside=b&&fits(s.actual,b);
   const options=corners(r,s,o);
   const corner=valid&&o.wall&&(!o.draft||!enteringDistance.has(o))&&mm(o.distX,true)===0&&mm(o.distY,true)===0&&
     options.find(c=>c.refX===o.refX&&c.refY===o.refY);
   const lines=[];
   r.points.forEach((point,j)=>{
     const ref=reference(r,s,s.dir[j][0]==='x'?'y':'x',point.id);
     const f=fields[pNumber(ref)-1];
     const q=inside?measureLine(r,s,o,b,ref):null;
     const direct=q&&!q.error&&(q.end[ref.key]-q.start[ref.key])*ref.sign>=0;
     f.walls.push({id:point.id,j,q:direct?q:null});
   });
   for(const f of fields){
     const current=f.walls.find(a=>a.id===o['ref'+f.K]);
     const direct=f.walls.filter(a=>a.q);
     const chosen=direct.find(v=>v.id===controlWalls.get(o)?.[f.n]);
     f.alternatives=direct.length>1&&!current?direct:[];
     const wall=current||chosen||(direct.length===1?direct[0]:f.walls.length===1?f.walls[0]:null);
     const locked=o.wall&&o['ref'+f.K]===o.wall;
     f.hide=!!((corner||locked)&&!current&&!wall?.q);
     // A line has only one supporting edge. Preserve editing along that wall
     // even if its end is exactly at a corner (r2 zero-width objects).
     const constrained=locked||corner&&w>0;
     f.fixed=!!(current&&constrained);
     f.control=!!(!current&&constrained);
     f.id=wall?.id||'';
     f.raw=current?o['dist'+f.K]:'';
     const measuredAxis=!!o['ref'+f.K]&&mm(o['dist'+f.K],true)!==null;
     // Only show a derived value on a verified ray.
     const opposite=r.points.length===4&&measuredAxis&&b&&!preview?.error&&
       b[f.K.toLowerCase()]>=Math.min(...s.actual.map(a=>a[f.K.toLowerCase()]))&&
       b[f.K]<=Math.max(...s.actual.map(a=>a[f.K.toLowerCase()]));
     const canDerive=!current&&wall?.q&&(valid||opposite||measuredAxis&&!preview?.error)&&(direct.length===1||!!chosen);
     f.computed=canDerive?distanceLabel(wall.q.d):'';
     f.estimate=wall?.q&&!preview?.error&&!f.raw&&!canDerive?distanceLabel(wall.q.d):'';
     if(f.hide||!wall?.q||preview?.error||f.fixed||corner&&current)continue;
     lines.push({...wall.q,rough:wall.q.d,n:f.n,d:canDerive||current&&measuredAxis?wall.q.d:null,computed:!!canDerive});
   }
   return {fields,lines,corners:options,corner,b};
 }
 function pFields(i){
   return directions.map(n=>`<div class="p-row" data-p-row="${n}">
     <label for="p${n}-${i}">P${n}</label>
     <input id="p${n}-${i}" data-index="${i}" data-object="p${n}" inputmode="decimal" autocomplete="off" aria-label="P${n} in Metern">
     <span>m</span>
   </div>`).join('');
 }
 function updatePFields(r,o,i,card,data){
   const select=card.querySelector('[data-object="wall"]');
   const options=[['','Frei im Raum'],...r.points.map((p,j)=>[p.id,label(r,j)]),
     ...data.corners.map(c=>['corner-'+c.i,'Ecke E'+(c.i+1)+' · W'+(c.prev+1)+' / W'+(c.i+1)])];
   const chosen=data.corner?'corner-'+data.corner.i:o.wall;
   if(select.dataset.options!==JSON.stringify(options)){
     select.innerHTML=choices(options,chosen);select.dataset.options=JSON.stringify(options);
   }
   select.value=chosen;
   for(const f of data.fields){
     const row=card.querySelector('[data-p-row="'+f.n+'"]'),input=row.querySelector('input');
     row.hidden=f.hide;
     const value=f.fixed?'0,00':f.raw||f.computed||'';
     if(document.activeElement!==input||f.fixed)input.value=value;
     input.readOnly=!!(f.fixed||f.control);input.disabled=!f.id;
     input.placeholder=f.estimate||(!f.id?'Wand im Plan':'');
     input.dataset.origin=f.fixed?'fixed':f.computed?'derived':f.raw?'entered':'open';
     input.title=f.fixed?'Wandkontakt':f.computed?'Berechnet':'Eingabe';
     input.dataset.wall=f.id;
   }
 }
 function measured(r,s,o,l,w){
   const dims={x:o.vertical?w:l,y:o.vertical?l:w},b={},lines=[];
   const refs=['x','y'].map(k=>reference(r,s,k,o['ref'+k.toUpperCase()]));
   if(!refs.every(Boolean))return {error:o.wall?'Ein Abstand entlang der Wand fehlt.':'Je Achse ein Maß eingeben. Bei mehreren Bezügen Wand im Plan wählen.'};
   for(const ref of refs){
     const {key,a,sign}=ref,K=key.toUpperCase(),d=mm(o['dist'+K],true);
     if(d===null)return {error:o.wall?'Abstand entlang der Wand ab null eingeben.':'Je Achse einen Abstand ab null eingeben.'};
     if(o.wall===o['ref'+K]&&d!==0)return {error:'Wandbindung braucht Abstand 0.'};
     b[key]=a[key]+sign*d-(sign<0?dims[key]:0);
     b[K]=b[key]+dims[key];
   }
   if(!fits(s.actual,b))return {b,error:'Objekt liegt ganz oder teilweise außerhalb des Raums.'};
   for(const ref of refs){
     const result=measureLine(r,s,o,b,ref);
     if(result.error)return {b,error:result.error};
     lines.push(result);
   }
   return {b,lines};
 }
 function calculateObjects(r,s){
   const previews=new Map(),boxes=[],issues=new Map(),deferred=new Set(),overlap=new Set(),contacts=[],items=r.objects||[];
   const poly=s.actual;
   const origin=s.valid?{x:Math.min(...poly.map(p=>p.x)),y:Math.min(...poly.map(p=>p.y))}:null;
   for(const [i,item] of items.entries()){
     const l=mm(item.length),w=mm(item.width,true);
     const fail=m=>issues.set(i,m);
     if(l===null||w===null){fail('Länge größer null und Breite ab null in m eingeben.');continue;}
     if(!s.valid){deferred.add(i);fail('Zuerst Grundriss und Wandmaße prüfen.');continue;}
     let x,y,X,Y;
     if('refX' in item){
       const m=measured(r,s,item,l,w);
       if(m.b)previews.set(i,m);
       if(m.error){fail(m.error);continue;}
       ({x,y,X,Y}=m.b);
     }else if(item.wall){
       const j=r.points.findIndex(p=>p.id===item.wall),offset=mm(item.offset,true);
       if(j<0||offset===null){fail('Wand und Abstand ab der Startecke prüfen.');continue;}
       if(offset+l>s.lengths[j]){fail('Länge und Abstand reichen über W'+(j+1)+' hinaus.');continue;}
       const [k,sign]=s.dir[j],dx=k==='x'?sign:0,dy=k==='y'?sign:0;
       const depth=(s.clockwise?1:-1)*w;
       x=poly[j].x+dx*offset;y=poly[j].y+dy*offset;
       X=x+dx*l-dy*depth;Y=y+dy*l+dx*depth;
     }else{
       const a=mm(item.left,true),b=mm(item.top,true);
       if(a===null||b===null){fail('Beide Abstände zum linken und oberen Raumrand in m eingeben.');continue;}
       x=origin.x+a;y=origin.y+b;
       X=x+(item.vertical?w:l);Y=y+(item.vertical?l:w);
     }
     const box={i,item,x:Math.min(x,X),y:Math.min(y,Y),X:Math.max(x,X),Y:Math.max(y,Y)};
     if(!fits(poly,box)){fail('Objekt liegt ganz oder teilweise außerhalb des Raums.');continue;}
     for(const other of boxes){
       if(Math.max(box.x,other.x)<Math.min(box.X,other.X)&&Math.max(box.y,other.y)<Math.min(box.Y,other.Y)){
         overlap.add(other.i);overlap.add(i);
       }
     }
     boxes.push(box);
   }
   // Intersect every wall with the actual rectangle, including other walls at corners.
   let total=0,shared=false;
   if(s.valid&&items.some(o=>o.wall)){
     poly.forEach((p,j)=>{
       const [axis,sign]=s.dir[j],onX=axis==='x';
       const spans=(s.ranges.get(j)||[]).map(a=>[a.start,a.end]);
       const doorSum=unionLength(spans);
       for(const b of boxes){
         if(!b.item.wall)continue;
         if(onX?p.y!==b.y&&p.y!==b.Y:p.x!==b.x&&p.x!==b.X)continue;
         const a=((onX?b.x:b.y)-p[axis])*sign,z=((onX?b.X:b.Y)-p[axis])*sign;
         const start=Math.max(0,Math.min(a,z)),end=Math.min(s.lengths[j],Math.max(a,z));
         if(end>start){
           if(spans.some(([u,v])=>start<v&&end>u))shared=true;
           spans.push([start,end]);
         }
       }
       const extra=unionLength(spans)-doorSum;
       if(extra)contacts.push([j,extra]);
       total+=extra;
     });
     if(s.trim!==null)s.trim-=total;
   }
   if(items.some((o,i)=>o.wall&&issues.has(i)))s.trim=null;
   const deduction=s.valid&&!issues.size?coveredArea(boxes):null;
   return {previews,boxes,issues,deferred,overlap,shared,contacts,total,deduction,net:deduction===null?null:s.area-deduction};
 }
 function square(v){
   return v===null?'offen':(v/1000000n).toLocaleString('de-AT')+(','+String(v%1000000n).padStart(6,'0')).replace(/0+$/,'').replace(/,$/,'')+' m²';
 }
 const tolerance=200; // mm per pair of opposite directions
 const exceedsTolerance=s=>Math.max(Math.abs(s.x),Math.abs(s.y))>tolerance;
 function differences(s){
   if(s.perimeter===null||!s.x&&!s.y)return '';
   const m=n=>(n/1000).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:3});
   const group=(k,sign)=>{
     const ids=s.dir.map(([axis,d],i)=>axis===k&&d===sign?i:-1).filter(i=>i>=0);
     const sum=ids.reduce((total,i)=>total+s.lengths[i],0);
     return '<span class="conflict-'+(sign>0?'a':'b')+'">'+ids.map(i=>'W'+(i+1)).join(' + ')+': '+m(sum)+' m</span>';
   };
   const both=s.x&&s.y;
   return '<div class="room-math balance" role="alert"><strong>Wandmaße passen nicht zusammen</strong>'+['x','y'].filter(k=>s[k]).map(k=>
     '<div>'+group(k,1)+' · '+group(k,-1)+'<br>Abweichung: '+m(Math.abs(s[k]))+' m</div>').join('')+
     (both?'Beide Richtungen weichen ab. Bitte zuerst eine Richtung nachmessen und berichtigen.':
      exceedsTolerance(s)?'Bitte '+(s.dir.filter(([k])=>s[k]).length===2?'beide Wände':'die markierten Wände')+' nochmals messen und das betreffende Maß korrigieren.':
      'Bis 0,20 m Abweichung. Wand auswählen und „Korrektur prüfen“.')+'</div>';

 }
 function solve(r){
   const bad=new Set(),errors=[],doorErrors=new Map(),deferredDoors=new Set(),ranges=new Map();
   const wall=walls(r),lengths=wall.map(effective),actual=[];
   let x=0,y=0,perimeter=0,openings=0;
   const fail=message=>errors.push(message);
   const shape=shapeError(r.points,r.closed);
   if(shape)fail(shape);
   if(!r.closed)fail('Skizze an der ersten Ecke schließen und alle Wände messen.');
   const dir=wall.map((p,i)=>{
     const b=ends(r,i)[1],k=axis(p,b);
     if(lengths[i]===null)bad.add(i);
     return [k,Math.sign(b[k]-p[k])];
   });
   if(r.closed&&bad.size)fail('Maß fehlt oder ist ungültig bei Wand '+[...bad].map(i=>i+1).join(', ')+'. In Metern mit bis zu drei Nachkommastellen eingeben.');
   const sums={left:0,right:0,up:0,down:0},complete=r.closed&&!bad.size&&wall.length>=4;
   if(complete){
     for(const [i,[k,sign]] of dir.entries()){
       actual.push({x,y});
       if(k==='x')x+=lengths[i]*sign;else y+=lengths[i]*sign;
       perimeter+=lengths[i];
       sums[k==='x'?(sign>0?'right':'left'):(sign>0?'down':'up')]+=lengths[i];
     }
     if(x||y)fail('Grundriss schließt nicht. Fläche und Zierleisten offen.');
     if(!errors.length){
       const issue=shapeError(actual,true);
       if(issue)fail(issue+' Fläche offen.');
     }
   }
   const mark=(d,s)=>doorErrors.set(d.id,s);
   for(const d of r.doors){
     const i=wall.findIndex(p=>p.id===d.wall),{width:w,start:a,end}=doorPosition(d,lengths[i]);
     if(errors.length||lengths[i]==null){
       const entered='endOffset' in d?end:a;
       if(w!==null&&entered!==null)deferredDoors.add(d.id);
       mark(d,w===null||entered===null?'Position offen · Türbreite in cm und P1 oder P2 in m prüfen.':'Position offen · Wandmaße prüfen.');
       continue;
     }
     if(w===null||a===null||end===null){mark(d,'Position offen · Türbreite in cm und P1 oder P2 in m prüfen.');continue;}
     if(a<0||end<0){mark(d,'Die Tür reicht über Wand '+(i+1)+' hinaus.');continue;}
     const list=ranges.get(i)||[];
     for(const other of list)if(a<other.end&&a+w>other.start){
       for(const door of [other.d,d])mark(door,'Türöffnungen an Wand '+(i+1)+' überschneiden sich.');
     }
     list.push({start:a,end:a+w,d});ranges.set(i,list);
     openings+=w;
   }
   const valid=!errors.length;
   const twice=valid?signedArea2(actual):0n;
   // Orthogonal polygons with integral vertices have integral square millimetres.
   const area=valid?(twice<0n?-twice:twice)/2n:null;
   const s={valid,actual,bad,errors,ranges,doorErrors,deferredDoors,clockwise:twice>0n,lengths,
     area,dir,sums,x,y,perimeter:complete?perimeter:null,trim:valid&&!doorErrors.size?perimeter-openings:null,openings};
   s.objects=calculateObjects(r,s);return s;
 }
 function suggestion(r,i){
   const s=solve(r);
   if(s.perimeter===null||!s.dir[i])return {reason:'Zuerst alle Wände gültig bemaßen und die Skizze schließen.'};
   if(exceedsTolerance(s))return {reason:'Mehr als 0,20 m Abweichung. Bitte erneut messen.'};
   if(s.x&&s.y)return {reason:'Beide Richtungen weichen ab. Bitte zuerst eine Richtung nachmessen. Keine Übernahme.'};
   const [k,sign]=s.dir[i],delta=-s[k]*sign,n=s.lengths[i]+delta;
   if(!delta)return {reason:'In dieser Richtung ist keine Korrektur nötig.'};
   if(n<=0||n>=1e9)return {reason:'Das rechnerische Maß liegt außerhalb des gültigen Bereichs.'};
   const copy=clone(r),value=String(n/1000).replace('.',',');
   copy.points[i].corrected=value;
   const next=solve(copy);
   const reason=!next.valid?'Kein gültiger Grundriss. '+next.errors.join(' '):
     next.doorErrors.size?'Bitte zuerst die Türmaße prüfen. Die geänderte Wand muss zu allen Türen passen.':'';
   return {value,n,delta,reason,checkObjects:!!next.objects.issues.size};
 }
 function attach(r,x,y){
   const pts=r.points,last=pts.at(-1),p={x,y,id:uuid(),length:''};
   if(last){
     const horizontal=pts.length>1?axis(pts.at(-2),last)==='y':Math.abs(x-last.x)>=Math.abs(y-last.y);
     if(horizontal)p.y=last.y;else p.x=last.x;
     if(Math.abs(p.x-last.x)+Math.abs(p.y-last.y)<8)return 'Weiter entfernt tippen. Die nächste Wand verläuft '+(horizontal?'waagrecht.':'senkrecht.');
   }
   const error=shapeError([...pts,p],false);if(error)return error;
   pts.push(p);
 }
 function close(r){
   const pts=clone(r.points);
   if(pts.length<3)return 'Mindestens drei Ecken setzen und dann schließen.';
   const a=pts[0],b=pts.at(-1),k=axis(pts.at(-2),b);
   if(pts.length%2){
     const p={...b,id:uuid(),length:''};
     const next=k==='x'?'y':'x';p[next]=a[next];pts.push(p);
   }else{
     const prev=pts.at(-2);
     if((b[k]-prev[k])*(a[k]-prev[k])<=0)return 'Die letzte Wand würde beim Schließen entfallen oder ihre Richtung wechseln. Bitte die letzten Ecken korrigieren.';
     b[k]=a[k];
   }
   const error=shapeError(pts,true);if(error)return error;
   r.points=pts;r.closed=true;
 }
 function move(r,i,x,y){
   const pts=clone(r.points),a=pts[i];
   const loop=r.closed||!shapeError(r.points,true);
   for(const j of [i-1,i+1]){
     const b=pts[j]||(loop?pts[(j+pts.length)%pts.length]:null);
     if(!b)continue;
     if(b.x===a.x)b.x=x;else b.y=y;
   }
   a.x=x;a.y=y;
   const error=shapeError(pts,loop);if(error)return error;
   for(const [j,p] of walls(r).entries()){
     const k=axis(...ends(r,j));
     if((ends(r,j)[1][k]-p[k])*(pts[(j+1)%pts.length][k]-pts[j][k])<=0)return 'Eine Wand würde ihre Richtung wechseln. Ecke anders setzen.';
   }
   r.points=pts;
 }
 let showMeasures=true,activeDoor='',doorDrag=null;
 let section='';
 function resetView(){
   section='';expanded.clear();activeObject=activeDoor='';doorDrag=drag=null;corner=-1;
   mode=current()?.closed?'walls':'draw';resetZoom();
 }
 const expanded=new Set(),preferences=new Map();
 let selectedId='',corner=-1,mode='draw',notice='',chosenWall=0;
 function current(){
   const rooms=S.order.rooms||[];
   return rooms.find(r=>r.id===selectedId)||rooms[0];
 }
 function select(r){
   if(selectedId&&selectedId!==r?.id)preferences.set(selectedId,{chosenWall,mode});
   const pref=selectedId===r?.id?{chosenWall,mode}:preferences.get(r?.id);
   forgetSteps();resetView();
   selectedId=r?.id||'';corner=-1;chosenWall=Math.min(pref?.chosenWall||0,Math.max(0,(r?.points.length||0)-1));notice='';mode=r?.closed?'walls':'draw';
 }
 const label=(r,i)=>'Wand '+(i+1)+' · E'+(i+1)+' → E'+((i+1)%r.points.length+1);
 const pt=p=>p.x+','+p.y;
 function geometry(r,s){
   const exact=s.valid&&mode!=='move';
   if(!exact)return r.points;
   const x=s.actual.map(p=>p.x),y=s.actual.map(p=>p.y);
   const x0=Math.min(...x),x1=Math.max(...x),y0=Math.min(...y),y1=Math.max(...y);
   let gap=0;
   for(const d of r.doors)if(d.swing==='out'&&doorMM(d,'width')<=s.lengths[r.points.findIndex(p=>p.id===d.wall)])gap=Math.max(gap,doorMM(d,'width')||0);
   const zoom=Math.min(642/(x1-x0+2*gap),406/(y1-y0+2*gap));
   return s.actual.map(p=>({x:400+(p.x-(x1+x0)/2)*zoom,y:270+(p.y-(y1+y0)/2)*zoom}));
 }
 function doorMeasures(a,b,from,to,exact,width,side,clearance,length){
   const L=Math.hypot(b.x-a.x,b.y-a.y),dx=(b.x-a.x)/L,dy=(b.y-a.y)/L;
   const reverse=dx<0||dy<0;
   const angle=Math.atan2(dy,dx)*180/Math.PI;
   const base=side*(48+clearance);
   const text=(x,t,offset)=>'<text transform="translate('+x+' '+offset+') rotate('+(reverse?180:0)+')" y="4" text-anchor="middle" fill="#16496c" font-size="14" font-weight="700" paint-order="stroke" stroke="white" stroke-width="4">'+esc(t)+'</text>';
   let svg='<g pointer-events="none" transform="translate('+pt(a)+') rotate('+angle+')">';
   for(const [p,u,v] of [[1,0,from*L],[2,to*L,L]]){
     const mid=(u+v)/2;
     svg+='<g tabindex="0" role="button" pointer-events="all" data-door-guide="P'+p+'">';
     if(v-u>1){
       svg+='<path d="M'+u+' '+base+'H'+v+'" stroke="#24658a" stroke-width="2" '+(exact?'':'stroke-dasharray="6 4"')+'/>';
       if(v-u>17)svg+='<path d="M'+u+' '+base+'l8 -4v8zM'+v+' '+base+'l-8 -4v8z" fill="#24658a"/>';
     }else svg+='<circle cx="'+u+'" cy="'+base+'" r="4" stroke="#24658a" stroke-width="2" fill="white"/>';
     const value=Math.round((v-u)*length/L);
     const tx=p===1?Math.min(mid,L/2-61):Math.max(mid,L/2+61);
     const lift=width!==null&&Math.abs(tx-(from+to)*L/2)<82?25:11;
     svg+='<rect x="'+(tx-58)+'" y="'+(base+side*lift-15)+'" width="116" height="30" fill="transparent"/>'+
       text(tx,'P'+p+' · '+(exact?'':'≈ ')+decimal(value)+' m',base+side*lift)+'</g>';
   }
   if(width!==null)svg+=text((from+to)*L/2,decimal(width)+' m',base);
   return svg+'</g>';
 }
 function doors(r,s,pts,used){
   let svg='';
   for(const [i,d] of r.doors.entries()){
     const j=r.points.findIndex(p=>p.id===d.wall);
     const a=pts[j],b=pts[(j+1)%pts.length],x=b.x-a.x,y=b.y-a.y;
     const at=v=>({x:a.x+x*v,y:a.y+y*v});
     const range=s.ranges.get(j)?.find(t=>t.d===d);
     const exact=!!range&&!s.doorErrors.has(d.id)&&s.valid&&mode!=='move';
     const active=mode==='doors'&&activeDoor===d.id;
     const width=doorMM(d,'width'),length=s.lengths[j];
     const span=width!==null&&s.valid&&width<=length?width/length:0;
     const from=range&&s.valid&&mode!=='move'?range.start/length:Math.max(0,Math.min(1-span,d.hint-span/2));
     const to=exact?range.end/length:from+span;
     if(active&&showMeasures&&s.valid&&(exact||span&&!d.offset&&!d.offsetCm&&!d.endOffset)){
       const clearance=Math.max(0,...r.doors.filter(t=>t.wall===d.wall&&t.swing==='out'&&doorMM(t,'width')<=length)
         .map(t=>doorMM(t,'width')*Math.hypot(x,y)/length));
       svg+=doorMeasures(a,b,from,to,exact,width,s.clockwise?-1:1,clearance,length);
       const side=s.clockwise?-1:1,L=Math.hypot(x,y);
       used.push({x:a.x+x/2-y/L*side*(59+clearance),y:a.y+y/2+x/L*side*(59+clearance),
                  w:x?Math.max(L/2+64,125):30,h:y?Math.max(L/2+64,125):30});
     }
     if(!exact&&!span){
       const q=at(d.hint);
       svg+='<g tabindex="0" role="button" data-door="'+i+'">'+
         '<circle cx="'+q.x+'" cy="'+q.y+'" r="10" stroke="transparent" stroke-width="18" fill="#ae5316"><title>Tür '+(i+1)+' · ungefähre Lage</title></circle></g>';continue;
     }
     const one=at(from),two=at(to);
     // Left / right viewed from the room, irrespective of the order of the corners.
     const hingeAtStart=(d.hinge==='left')===s.clockwise;
     const h=hingeAtStart?one:two,v=hingeAtStart?two:one;
     const sign=(s.clockwise?1:-1)*(d.swing==='in'?1:-1);
     const open={x:h.x-(two.y-one.y)*sign,y:h.y+(two.x-one.x)*sign};
     const radius=Math.hypot(v.x-h.x,v.y-h.y);
     used.push({x:(v.x+open.x)/2,y:(v.y+open.y)/2,w:radius/2+3,h:radius/2+3});
     const ink=exact?'#086451':'#ae5316';
     svg+='<g tabindex="0" role="button" class="door-symbol" data-rough="'+(!exact)+'" data-door="'+i+'"><title>Tür '+(i+1)+' · '+(d.hinge==='left'?'links':'rechts')+' · '+(d.swing==='in'?'innen':'außen')+'</title>'+
       '<path d="M'+pt(h)+' L'+pt(v)+'" stroke="#fff" stroke-width="9"/>'+
       '<line x1="'+h.x+'" y1="'+h.y+'" x2="'+v.x+'" y2="'+v.y+'" stroke="transparent" stroke-width="26"/>'+
       '<path d="M'+pt(v)+' A'+radius+' '+radius+' 0 0 '+((hingeAtStart?sign:-sign)>0?1:0)+' '+pt(open)+'" stroke="'+ink+'" stroke-dasharray="5 3" stroke-width="2" fill="none"/>'+
       '<path d="M'+pt(h)+' L'+pt(open)+'" stroke="'+ink+'" stroke-width="4"/><circle cx="'+h.x+'" cy="'+h.y+'" r="4" fill="'+ink+'"/>'+
       (!exact?'<path d="M'+pt(one)+'L'+pt(two)+'" stroke="#ae5316" stroke-dasharray="6 4" stroke-width="5"/>':'')+'</g>';
   }
   return svg;
 }
 function canvas(r,s){
   const pts=geometry(r,s),exact=s.valid&&mode!=='move';
   // Reserve space for the larger labels before placing them on a compact overview.
   const scale=r.closed&&!section?Math.min(1.65,Math.max(1,510/Math.max(300,innerHeight-(innerWidth>1000?355:640)))):1;
   const poly=pts.map(pt).join(' ');
   let svg='<defs><pattern id="floorGrid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="#dbe5ea" stroke-width="1.3"/></pattern></defs><rect x="-800" y="-540" width="2400" height="1620" fill="url(#floorGrid)"/><g id="roomInk">';

   if(r.closed)svg+='<polygon points="'+poly+'" fill="'+(exact?'#dceef7':'#e6edf1')+'" fill-opacity=".84"/>';
   const used=[],edges=[],leaders=[],labels=[],corners=[];
   const busy=(x,y,w,h,boxes)=>boxes.some(b=>Math.abs(x-b.x)<w+b.w+3&&Math.abs(y-b.y)<h+b.h+3);
   function place(mid,w,h,nx,ny,isCorner=false){
     const ok=(x,y)=>x>w&&x<800-w&&y>h&&y<540-h&&!busy(x,y,w,h,used)&&(isCorner||!busy(x,y,w,h,edges));
     const keep=(x,y)=>{const b={x,y,w,h};used.push(b);return b;};
     if(isCorner&&ok(mid.x,mid.y))return keep(mid.x,mid.y);
     for(let d=22;d<800;d+=12){
       for(const sign of [1,-1])for(let j=0;j<=d;j+=12)for(const off of j?[j,-j]:[0]){
         const x=mid.x+sign*d*nx+off*ny,y=mid.y+sign*d*ny+off*nx;
         if(ok(x,y))return keep(x,y);
       }
     }
     return null;
   }
   const lead=(a,b,c)=>leaders.push('<path pointer-events="none" d="M'+pt(a)+'L'+pt(b)+'" stroke="'+c+'" stroke-width="1.5"/>');
   if(showMeasures)pts.forEach((p,i)=>{
     const near=pts.find((v,j)=>j!==i&&Math.hypot(v.x-p.x,v.y-p.y)<29);
     const anchor=near?{x:p.x+Math.sign(p.x-near.x)*15,y:p.y+Math.sign(p.y-near.y)*15}:p;
     const q=place(anchor,11*scale,11*scale,1,0,true)||p;
     if(q.x!==p.x||q.y!==p.y){
       lead(p,q,'#224254');
       leaders.push('<circle cx="'+p.x+'" cy="'+p.y+'" r="3" fill="#224254"/>');
     }
     corners.push('<g data-corner="'+i+'" transform="translate('+pt(q)+') scale('+scale+')"><title>Ecke '+(i+1)+'</title><circle r="20" fill="transparent"/><circle r="11" fill="'+(corner===i?'#e6dd43':!i&&!r.closed?'#137356':'#fff')+'" stroke="#224254" stroke-width="2"/><text y="4.5" text-anchor="middle" font-size="13" font-weight="700" fill="'+(!i&&!r.closed&&corner!==i?'white':'#192327')+'">'+(i+1)+'</text></g>');
   });
   const tags=walls(r).map((wall,i)=>{
     const obj=mode==='objects'&&r.objects?.find(o=>o.id===activeObject);
     const a=pts[i],b=pts[(i+1)%pts.length],active=(mode==='objects'?
       obj?.wall&&(obj.wall===wall.id||mm(obj.distX,true)===0&&mm(obj.distY,true)===0&&[obj.refX,obj.refY].includes(wall.id)):chosenWall===i);
     const [k,sign]=s.dir[i],conflict=s.perimeter!==null&&s[k]!==0;
     const color=conflict?(sign>0?'#ab2424':'#672780'):active?'#075f9c':s.bad.has(i)?'#904313':'#15584b';
     const path='M'+pt(a)+'L'+pt(b);
     if(active)svg+='<path d="'+path+'" stroke="#ffc953" stroke-width="16" stroke-linecap="round"/>';
     svg+='<path data-edge="'+i+'" d="'+path+'" stroke="'+color+'" stroke-width="'+(active?8:5)+'" '+(s.bad.has(i)||conflict&&sign<0?'stroke-dasharray="10 5"':'')+' stroke-linecap="round"/>';
     const vertical=a.x===b.x,mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
     edges.push({...mid,w:Math.abs(b.x-a.x)/2+5,h:Math.abs(b.y-a.y)/2+5});
     const clockwise=exact?s.clockwise:r.closed?signedArea2(pts)>0n:true;
     const out=(clockwise?1:-1)*(vertical?Math.sign(b.y-a.y):-Math.sign(b.x-a.x));
     const val=s.lengths[i],state=conflict?'!':val===null?(wall.length?'!':'?'):wall.corrected?'K':'✓';
     const value=showMeasures&&val!==null?' '+meters(val)+' m':'';
     return {i,active,color,vertical,mid,out,state,value};
   });
   const doorInk=doors(r,s,pts,used);
   const reserve=(p,w,h)=>{
     const clear=(x,y)=>x>w&&x<800-w&&y>h&&y<540-h&&!busy(x,y,w,h,used)&&!busy(x,y,w,h,edges);
     for(let d=0;d<380;d+=12)for(const [dx,dy] of [[0,d],[0,-d],[d,0],[-d,0],[d,d],[-d,d],[d,-d],[-d,-d]]){
       const x=p.x+dx,y=p.y+dy;
       if(clear(x,y)){used.push({x,y,w,h});return {x,y};}
     }
     return place(p,w,h,1,0)||p;
   };
   svg+=objectDrawing(r,s,pts,reserve,edges,scale)+doorInk;

   if(!pts.length)svg+='<text x="400" y="258" text-anchor="middle" fill="#324d5d" font-size="24" font-weight="600">Erste Ecke antippen</text><text x="400" y="294" text-anchor="middle" fill="#52636c" font-size="19">Danach den Raum entlang der Wände skizzieren.</text>';
   for(const {i,active,color,vertical,mid,out,state,value} of tags){
     const id='W'+(i+1),width=29+id.length*11+value.length*8;
     const q=place(mid,scale*(vertical?14:width/2),scale*(vertical?width/2:14),vertical?out:0,vertical?0:out);
     if(!q){
       const ref=document.createElement('button');ref.textContent=id+value+' '+state;
       ref.dataset.index=i;ref.dataset.roomAction='wall';$('floorRefs').append(ref);continue;
     }
     lead(mid,q,color);
     if(active)leaders.push('<path d="M'+pt(mid)+'L'+pt(q)+'" stroke="#075f9c" stroke-width="3" pointer-events="none"/>');
     labels.push('<g tabindex="0" role="button" data-wall="'+i+'" transform="translate('+pt(q)+') rotate('+(vertical?-90:0)+') scale('+scale+')"><rect x="'+(-width/2)+'" y="-14" width="'+width+'" height="28" rx="6" fill="'+(active?color:'#fff')+'" stroke="'+color+'" stroke-width="'+(active?3:1)+'"/><text text-anchor="middle" y="5" font-size="16" font-weight="700" fill="'+(active?'white':color)+'">'+id+'<tspan font-size="14" font-weight="600">'+value+' '+state+'</tspan></text></g>');
   }
   return svg+leaders.join('')+labels.join('')+corners.join('')+'</g>';
 }
 // Keep blocked geometry in the solver. Only its secondary messages are redundant.
 function doorWarning(s,d){
   const issue=s.doorErrors.get(d.id);
   return s.deferredDoors.has(d.id)?'':issue||'';
 }
 function result(r,s){
   const o=s.objects;
   const metric=(k,v)=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>';
   const warn=m=>'<p class="floor-msg">'+esc(m)+'</p>';
   const errors=s.errors.filter(m=>!m.startsWith('Grundriss schließt nicht.')||!s.x&&!s.y);
   return '<div class="room-results">'+metric('Brutto-Raumfläche',square(s.area))+metric('Netto-Raumfläche',square(o.net))+
     metric('Umfang',s.perimeter!==null?meters(s.perimeter)+' lfm':'offen')+
     metric('Zierleisten',s.trim!==null?meters(s.trim)+' lfm':'offen')+'</div>'+
     (r.objects?.some(o=>o.draft)?warn('Vorschau · Entwurf bleibt erhalten. Mit „Objekt speichern“ abschließen.'):'')+
     (errors.length?warn(errors.join(' ')):'')+differences(s)+
     (r.doors.some(d=>doorWarning(s,d))?warn('Türmaße prüfen. Zierleistenlänge noch offen.'):'')+
     [...o.issues].filter(([i])=>!o.deferred.has(i)).map(([i,m])=>warn('Objekt '+(i+1)+' · '+m)).join('')+
     (o.overlap.size?warn([...o.overlap].map(i=>'O'+(i+1)).join(', ')+' überlappen. Gemeinsame Fläche zählt nur einmal.'):'')+
     (o.shared?warn('Gemeinsame Wandstrecken von Objekten oder Türen zählen nur einmal.'):'');

 }
 function fieldFor(k,v,i,what){
   return '<input aria-label="'+what+'" data-room-input="'+k+'" data-index="'+i+'" inputmode="decimal" type="text" autocomplete="off" placeholder="'+(k==='width'?'cm':'m')+'" value="'+esc(v)+'">';
 }
 const choices=(values,chosen)=>values.map(([k,v])=>'<option value="'+esc(k)+'" '+(chosen===k?'selected':'')+'>'+esc(v)+'</option>').join('');
 const panel=(q,kind,i)=>'<details class="room-'+kind+'" data-fold="'+q.id+'" '+(expanded.has(q.id)?'open':'')+'><summary data-select="'+kind+'" data-index="'+i+'"></summary>';
 function wallInfo(r,s,i){
   const p=r.points[i],v=s.lengths[i];
   return label(r,i)+' · '+(v===null?(p.length?'! '+p.length+' m ungültig':'? fehlt'):(p.corrected?'K ':'✓ ')+meters(v)+' m');
 }
 let activeObject='',drag=null,ignoreClick=0;
 let steps=[],lastField=null;
 function forgetSteps(){steps=[];lastField=null;drag=null;}
 function remember(r,field=null){
   if(field&&field===lastField)return;
   lastField=field;
   steps.push(r.closed?{objects:clone(r.objects||[]),activeObject}:{points:clone(r.points),corner,chosenWall});
   if(steps.length>40)steps.shift();
 }
 function back(r){
   const last=steps.pop();lastField=null;
   if(!last)return;
   if(last.points&&!r.closed){
     r.points=last.points;corner=last.corner;chosenWall=last.chosenWall;mode='draw';
   }else if(last.objects&&r.closed){
     r.objects=last.objects;activeObject=last.activeObject;expanded.add(activeObject);mode='objects';
   }else return;
   dirty();refresh();
 }
 function editObject(o){
   if(!o.draft){o.original=clone(o);o.draft=true;}
   activeObject=o.id;expanded.add(o.id);
 }
 function objectEditor(r){
   const items=r.objects||[],btn=(key,i,name,css='')=>'<button class="'+css+'" data-room-action="'+key+'" data-index="'+i+'">'+name+'</button>';
   const attr=(k,i)=>' data-object="'+k+'" data-index="'+i+'"';
   const field=(i,key,name)=>'<label>'+name+'<input'+attr(key,i)+' value="'+esc(items[i][key])+'" '+(key==='name'?'':'inputmode="decimal" placeholder="m"')+'></label>';
   const select=(i,key,name,pairs)=>'<label>'+name+'<select'+attr(key,i)+'>'+choices(pairs,items[i][key])+'</select></label>';
   const options=walls(r).map((p,j)=>[p.id,label(r,j)]);
   return '<button class="primary" data-room-action="add-object">+ Objekt</button>'+
     items.map((o,i)=>{
       const legacy='<p>Lage aus r5 · Abstände in m</p>'+(o.wall?field(i,'offset','Ab Startecke (m)'):
         '<div class="room-fields">'+field(i,'left','Von links')+field(i,'top','Von oben')+'</div>')+btn('convert',i,'Mit zwei Wänden einmessen');
       return panel(o,'obj-card',i)+field(i,'name','Name')+
         '<div class="room-fields">'+field(i,'length','Länge (m)')+field(i,'width','Breite (m)')+'</div>'+
         '<p>Länge '+((!('refX' in o)&&o.wall?axis(...ends(r,r.points.findIndex(p=>p.id===o.wall)))==='y':o.vertical)?'senkrecht':'waagrecht')+' · Breite ab 0</p>'+btn('rotate',i,'Um 90° drehen')+
         select(i,'wall','Lage',[['','Frei im Raum'],...options])+
         ('refX' in o?pFields(i):legacy)+
         '<div class="room-math" role="status" id="objStatus'+i+'"></div>'+
         '<div class="room-row">'+btn('accept-object',i,'Objekt speichern','primary')+btn('cancel-object',i,'Entwurf verwerfen')+btn('remove-object',i,'Entfernen')+'</div></details>';
     }).join('');
 }
 const distanceLabel=n=>(n/1000).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
 function objectDrawing(r,s,pts,reserve,edges,labelScale){
   if(!r.objects?.length)return '';
   const shapes=[],names=[],guides=[],highlights=[],placeNames=[];
   const scale=s.valid?Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y)/s.lengths[0]:0;
   const pix=p=>({x:pts[0].x+p.x*scale,y:pts[0].y+p.y*scale});
   const line=(p,q,c,n,d='')=>'<path d="M'+pt(p)+'L'+pt(q)+'" fill="none" stroke="'+c+'" stroke-width="'+n+'" stroke-dasharray="'+d+'"/>';
   const text=(x,y,t,c,size=15)=>'<text x="'+x+'" y="'+(y+5)+'" text-anchor="middle" font-size="'+size+'" font-weight="700" paint-order="stroke" stroke="white" stroke-width="4" fill="'+c+'">'+esc(t)+'</text>';
   for(const [i,o] of r.objects.entries()){
     let m=s.objects.previews.get(i);
     const active=mode==='objects'&&activeObject===o.id;
     const bad=s.objects.issues.has(i)&&!s.objects.deferred.has(i),color=bad?'#b23917':s.objects.overlap.has(i)?'#984920':'#236d94';
     const l=mm(o.length),w=mm(o.width,true);
     if(active&&s.valid){
       for(const id of [o.refX,o.refY]){
         const j=r.points.findIndex(p=>p.id===id);
         if(j>=0){
           const bound=o.wall&&(id===o.wall||mm(o.distX,true)===0&&mm(o.distY,true)===0);
           highlights.push('<g '+(bound?'data-bound="'+j+'"':'')+'>'+line(pts[j],pts[(j+1)%pts.length],bound?'#007969':'#5c3992',bound?9:5)+'</g>');
         }
       }
     }
     if(!l||w===null)continue;
     if(active&&scale&&'refX' in o){
       m=positionData(r,s,o,i);
     }
     const b=s.objects.boxes.find(q=>q.i===i)||m?.b;
     const rawW=(o.vertical?w:l)*scale,rawH=(o.vertical?l:w)*scale;
     let W=b?(b.X-b.x)*scale:rawW,H=b?(b.Y-b.y)*scale:rawH;
     let cx=b?pix(b).x+W/2:o.hint?.x??400,cy=b?pix(b).y+H/2:o.hint?.y??270;
     const off=!scale||cx-W/2<0||cx+W/2>800||cy-H/2<0||cy+H/2>540;
     if(off){
       const f=Math.min(220/Math.max(1,W),165/Math.max(1,H),1);
       W=scale?W*f:(o.vertical?w:l)*130/Math.max(w,l);
       H=scale?H*f:(o.vertical?l:w)*130/Math.max(w,l);
       cx=Math.max(W/2+15,Math.min(785-W/2,cx));cy=Math.max(H/2+15,Math.min(525-H/2,cy));
     }
     const x=cx-W/2,y=cy-H/2;
     shapes.push('<g tabindex="0" role="button" data-object-id="'+i+'" data-cx="'+cx+'" data-cy="'+cy+'"><rect x="'+x+'" y="'+y+'" width="'+Math.max(.1,W)+'" height="'+Math.max(.1,H)+'" fill="'+color+'" fill-opacity=".19" stroke="'+color+'" stroke-width="'+(!W||!H?13:active?5:3)+'" stroke-dasharray="'+(bad?'10 4':'')+'"/>'+
       '<rect x="'+(cx-Math.max(W,30)/2)+'" y="'+(cy-Math.max(H,30)/2)+'" width="'+Math.max(W,30)+'" height="'+Math.max(H,30)+'" fill="transparent"/></g>');
     const name=(bad?'! ':'')+(o.name.trim()||'Objekt '+(i+1))+(off?' · schematisch':'');
     let tx=Math.min(798-Math.min(350,name.length*5),Math.max(Math.min(350,name.length*5)+2,cx));
     let ty=Math.max(20,Math.min(520,cy));
     if(!H&&W)ty+=cy>270?-31:36;
     if(!W&&H)tx+=cx>400?-Math.max(66,name.length*5):Math.max(66,name.length*5);
     const dimensions=objectSize(r,o);
     const halfWidth=Math.max(Math.min(350,name.length*5),showMeasures?dimensions.length*4.8:0);
     // Place all object names after the active dimension lines and their touch targets.
     placeNames.push(()=>{
       const pos=reserve({x:tx,y:ty},halfWidth*labelScale,(showMeasures?21:11)*labelScale);
       if(Math.hypot(pos.x-cx,pos.y-cy)>15)names.push(line({x:cx,y:cy},pos,color,1.5));
       names.push(text(pos.x,pos.y-(showMeasures?10*labelScale:0),name,color,Math.min(16,1120/name.length)*labelScale));
       if(showMeasures)names.push(text(pos.x,pos.y+11*labelScale,dimensions,'#163d55',14*labelScale));

     });
     // Reserve all rays before placing the first distance label in narrow recesses.
     const rays=active&&!off&&showMeasures?m?.lines||[]:[];
     for(const q of rays){
       const a=pix(q.start),z=pix(q.end);
       edges.push({x:(a.x+z.x)/2,y:(a.y+z.y)/2,w:Math.abs(a.x-z.x)/2+4,h:Math.abs(a.y-z.y)/2+4});
     }
     for(const q of rays){
       const a=pix(q.start),z=pix(q.end),horizontal=q.key==='x',known=q.d!==null;
       // Keep a gripping area in the middle of a zero-depth object.
       if(!H&&!horizontal||!W&&horizontal){
         const u=horizontal?'y':'x',end=pts[(q.j+1)%pts.length];
         const low=Math.max(Math.min(pts[q.j][u],end[u]),horizontal?y:x);
         const shift=low+(a[u]-low)*0.16;
         const ray={x:q.start.x,y:q.start.y,X:q.end.x,Y:q.end.y};
         ray[u]=ray[u.toUpperCase()]=(shift-pts[0][u])/scale;
         if(fits(s.actual,{x:Math.min(ray.x,ray.X),X:Math.max(ray.x,ray.X),y:Math.min(ray.y,ray.Y),Y:Math.max(ray.y,ray.Y)}))a[u]=z[u]=shift;
       }
       const c=!known?'#694394':q.computed?'#476479':'#073a5a',dx=horizontal?0:7,dy=horizontal?7:0;
       const length=Math.hypot(z.x-a.x,z.y-a.y);
       let mark=line(a,z,c,known?(q.computed?1.8:3.6):2.7,known?'':'7 4');
       for(const v of [a,z])mark+=line({x:v.x-dx,y:v.y-dy},{x:v.x+dx,y:v.y+dy},c,3);
       if(length>13){
         const angle=Math.atan2(z.y-a.y,z.x-a.x)*180/Math.PI;
         if(length>24)mark+='<path transform="translate('+pt(a)+') rotate('+angle+')" d="M0 0L11 -5V5Z" fill="'+c+'"/>';
         mark+='<path transform="translate('+pt(z)+') rotate('+angle+')" d="M0 0L-11 -5V5Z" fill="'+c+'"/>';
       }else if(!length){
         mark+='<circle cx="'+z.x+'" cy="'+z.y+'" r="5" stroke="'+c+'" stroke-width="3" fill="white"/>';
       }
       const label='P'+q.n+' · '+distanceLabel(q.d??q.rough)+' m';
       const pad=label.length*4+10;
       const sign=s.dir[q.j][1]*(horizontal?-1:1)*(s.clockwise?1:-1);
       const tx=horizontal?a.x+sign*Math.max(length/2,pad):a.x+(a.x>685?-1:1)*pad;
       const ty=horizontal?a.y-(length<2*pad||!H?(a.y<120?-46:46):17):a.y+sign*Math.max(length/2,18);
       const middle={x:(a.x+z.x)/2,y:(a.y+z.y)/2};
       if(!H||!W)edges.push({...middle,w:Math.abs(a.x-z.x)/2+3,h:Math.abs(a.y-z.y)/2+3});
       const {x:lx,y:ly}=reserve({x:Math.max(68,Math.min(732,tx)),y:Math.max(18,Math.min(522,ty))},pad,16);
       if(Math.hypot(lx-middle.x,ly-middle.y)>25)mark+=line(middle,{x:lx,y:ly},c,1.4,known?'':'4 3');
       mark+=line(a,z,'transparent',24)+'<rect x="'+(lx-pad)+'" y="'+(ly-16)+'" width="'+(2*pad)+'" height="32" fill="transparent"/>'+text(lx,ly,label,c,15);
       guides.push('<g tabindex="0" role="button" pointer-events="all" data-guide="P'+q.n+'" data-wall-index="'+q.j+'" data-origin="'+(!known?'open':q.computed?'derived':'entered')+'" data-measured="'+(known&&!q.computed)+'">'+mark+'</g>');
     }
   }
   for(const placeName of placeNames)placeName();
   return '<g pointer-events="none">'+highlights.join('')+'</g>'+shapes.join('')+'<g pointer-events="none">'+names.join('')+guides.join('')+'</g>';
 }
 function bindWall(r,o,id){
   o.wall=id;
   if(!id)return;
   const j=r.points.findIndex(p=>p.id===id);
   const k=axis(...ends(r,j))==='x'?'Y':'X';
   o['ref'+k]=id;o['dist'+k]='0';
 }
 function convert(r,o){
   if('refX' in o)return;
   if(o.wall)o.vertical=axis(...ends(r,r.points.findIndex(p=>p.id===o.wall)))==='y';
   Object.assign(o,{refX:'',refY:'',distX:'',distY:'',left:'',top:'',offset:''});
   bindWall(r,o,o.wall);
 }
 function objectClick(r,i,action){
   if(!solve(r).valid)return;
   const items=r.objects??=[];
   if(action==='add-object'){
     showMeasures=true;
     remember(r);
     const o={id:uuid(),name:'',wall:'',length:'',width:'',left:'',top:'',offset:'',vertical:false,draft:true};
     convert(r,o);items.push(o);editObject(o);dirty();refresh();
     document.querySelector('[data-object="name"][data-index="'+(items.length-1)+'"]').focus();return;
   }
   const o=items[i];if(!o)return;
   if(action==='accept-object')return run(async()=>{
     const problem=solve(r).objects.issues.get(i);
     if(problem){notice=problem;update();return;}
     const previous=clone(o);
     delete o.original;delete o.draft;delete o.hint;dirty();
     try{await persist(false);}catch(error){items[i]=previous;update();throw error;}
     forgetSteps();expanded.delete(o.id);activeObject='';refresh();toast('Objekt und Raum gespeichert.');
   });
   if(action==='remove-object'||action==='cancel-object'){
     const cancel=action==='cancel-object';
     if(!confirm(cancel?'Entwurf verwerfen? '+(o.original?'Der vorherige Stand wird wiederhergestellt.':'Das neue Objekt entfällt.'):'Objekt „'+o.name+'“ entfernen?'))return;
     remember(r);
     if(cancel&&o.original)items[i]=o.original;else items.splice(i,1);
     activeObject='';
   }else{
     remember(r);editObject(o);convert(r,o);
     if(action==='rotate')o.vertical=!o.vertical;
   }
   dirty();refresh();
 }
 function objectInput(e){
   const el=e.target,k=el.dataset.object;
   if(!k||S.view!=='rooms'||e.type!==(el.tagName==='SELECT'?'change':'input'))return;
   const r=current(),i=Number(el.dataset.index),o=r?.objects?.[i];
   if(!o||!solve(r).valid)return;
   if(k==='wall'&&(o.offset||o.left||o.top||o.distX||o.distY)&&!confirm('Lage wechseln und betroffene Abstände neu einmessen?')){update();return;}
   remember(r,el.tagName==='INPUT'?el:null);editObject(o);
   if(/^p[1-4]$/.test(k)){
     const K=Number(k.at(-1))<3?'X':'Y';
     enteringDistance.add(o);
     o['ref'+K]=el.dataset.wall;
     o['dist'+K]=el.value;
     dirty();update();return;
   }
   if(k==='wall'||k.startsWith('ref')){
     convert(r,o);
     if(k==='wall'){
       if(el.value.startsWith('corner-')){
         const c=corners(r,solve(r),o).find(c=>'corner-'+c.i===el.value);
         if(!c){refresh();return;}
         enteringDistance.delete(o);
         Object.assign(o,{wall:o.vertical?c.refX:c.refY,refX:c.refX,refY:c.refY,distX:'0',distY:'0'});
         dirty();refresh();return;
       }
       if(o.wall&&mm(o.distX,true)===0&&mm(o.distY,true)===0)o.distX=o.distY='';
       if(o.wall&&o.wall!==el.value)o[o.refX===o.wall?'distX':'distY']='';
       bindWall(r,o,el.value);
     }else{o[k]=el.value;o['dist'+k.at(-1)]='';}
     dirty();refresh();return;
   }
   o[k]=el.value;dirty();update();
 }
 // Snap in screen pixels. Only a full edge can bind. Ambiguous parallel
 // sides remain unbound. The coordinate along a single wall stays a hint.
 function dragged(r,s,original,x,y,tolerance){
   const o={...original};convert(r,o);
   Object.assign(o,{hint:{x:Math.max(0,Math.min(800,x)),y:Math.max(0,Math.min(540,y))},
     wall:'',distX:'',distY:'',refX:'',refY:''});
   const l=mm(o.length),w=mm(o.width,true);
   if(!s.valid||!l||w===null)return o;
   const pts=geometry(r,s),scale=Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y)/s.lengths[0];
   const half={x:(o.vertical?w:l)*scale/2,y:(o.vertical?l:w)*scale/2};
   const near={x:[],y:[]};
   for(const [j,a] of pts.entries()){
     const u=s.dir[j][0],k=u==='x'?'y':'x',end=pts[(j+1)%pts.length];
     const ref=reference(r,s,k,r.points[j].id);
     const delta=(o.hint[k]-a[k])*ref.sign-half[k];
     if(delta>tolerance||delta< -2*tolerance)continue;
     if(o.hint[u]+half[u]<Math.min(a[u],end[u])-tolerance||o.hint[u]-half[u]>Math.max(a[u],end[u])+tolerance)continue;
     near[k].push(r.points[j].id);
   }
   const X=near.x.length===1&&near.x[0],Y=near.y.length===1&&near.y[0];
   if(X&&Y&&corners(r,s,o).some(c=>c.refX===X&&c.refY===Y)){
     return Object.assign(o,{wall:o.vertical?X:Y,refX:X,refY:Y,distX:'0',distY:'0'});
   }
   for(const id of [X,Y])if(id){
     const j=r.points.findIndex(p=>p.id===id),u=s.dir[j][0],a=pts[j],b=pts[(j+1)%pts.length];
     if(!half[u]||o.hint[u]-half[u]<Math.min(a[u],b[u])-.01||o.hint[u]+half[u]>Math.max(a[u],b[u])+.01)continue;
     const test={...o};bindWall(r,test,id);
     const centre={x:(o.hint.x-pts[0].x)/scale,y:(o.hint.y-pts[0].y)/scale};
     if(fits(s.actual,draftGuides(r,s,test,centre,l,w).b))return test;
   }
   return o;
 }
 function pointer(e){
   const svg=$('floorBoard');
   if(!svg||S.view!=='rooms'||S.busy||mode!=='objects'||!e.isPrimary)return;
   const r=current(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   if(e.type==='pointerdown'){
     const node=e.target.closest('[data-object-id]');if(!node||e.button!==0)return;
     if(!solve(r).valid||savedRoom(r)&&activeObject!==r.objects[Number(node.dataset.objectId)].id)return;
     drag={node,p,id:e.pointerId,i:Number(node.dataset.objectId)};
     svg.setPointerCapture(e.pointerId);return;
   }
   if(!drag||drag.id!==e.pointerId)return;
   const {node,i}=drag,dx=p.x-drag.p.x,dy=p.y-drag.p.y;
   const proposal=()=>dragged(r,solve(r),r.objects[i],+node.dataset.cx+dx,+node.dataset.cy+dy,
     (e.pointerType==='touch'?9:5)/svg.getScreenCTM().a);
   const moving=Math.hypot(dx,dy)*svg.getScreenCTM().a>(e.pointerType==='touch'?7:4);
   if(e.type==='pointermove'){
     if(moving)drag.moved=true;
     if(drag.moved){
       const preview={...r,objects:r.objects.slice()};
       preview.objects[i]=proposal();
       const previous=activeObject;activeObject=preview.objects[i].id;
       $('floorRefs').replaceChildren();svg.innerHTML=canvas(preview,solve(preview));
       activeObject=previous;
     }
     return;
   }
   const moved=drag.moved||moving;drag=null;
   if(e.type==='pointercancel'){update();return;}
   ignoreClick=performance.now()+350;
   const o=r.objects[i];if(!o)return;
   if(moved){
     if((!o.draft||o.original||o.distX&&o.refX!==o.wall||o.distY&&o.refY!==o.wall||o.offset||o.left||o.top)&&!confirm('Verschieben und Abstände neu einmessen?')){update();return;}
     remember(r);editObject(o);convert(r,o);
     Object.assign(o,proposal());controlWalls.delete(o);enteringDistance.delete(o);dirty();
   }
   expanded.add(o.id);activeObject=o.id;refresh();
   if(!moved){
     const panel=document.querySelector('[data-object="name"][data-index="'+i+'"]')?.closest('details');
     panel?.querySelector('summary')?.focus({preventScroll:true});
     const aside=panel?.closest('aside');
     if(aside&&aside.scrollHeight>aside.clientHeight)aside.scrollTop+=panel.getBoundingClientRect().top-aside.getBoundingClientRect().top-10;
   }
 }
 function editor(r,s){
   if(mode==='objects')return objectEditor(r);
   if(!r.closed&&!r.points.some(p=>p.length))return '<h2>Skizze zeichnen</h2><p>Ecken der Reihe nach setzen. Zum Ändern eine Ecke wählen. Nach „Form schließen“ beginnt die Bemaßung.</p>';
   if(mode==='doors'){
     const items=walls(r).map((p,i)=>[p.id,label(r,i)]);
     return '<button class="primary" id="addDoor" data-room-action="door-add">+ Neue Tür</button>'+
       '<select id="doorWall" aria-label="Wand für neue Tür">'+choices(items,r.points[chosenWall]?.id)+'</select>'+
       '<p>Links und rechts aus dem Raum gesehen, mit Blick zur Wand. Der Punkt markiert den Anschlag.</p>'+
       r.doors.map((d,i)=>panel(d,'door',i)+'<div class="room-row"><strong>Tür '+(i+1)+'</strong><button data-room-action="door-remove" data-index="'+i+'">Entfernen</button></div>'+
         '<select aria-label="Tür '+(i+1)+' · Wand" data-door-key="wall" data-index="'+i+'">'+choices(items,d.wall)+'</select>'+
         ['width','offset'].map(k=>d[k]&&doorMM(d,k)===null?'<p class="floor-msg">Ungültige Altangabe '+(k==='width'?'Breite':'Abstand')+' in m · '+esc(d[k])+'</p>':'').join('')+
         '<div class="room-fields"><label>Breite (cm)'+fieldFor('width',cmValue(d,'width'),i,'Türbreite '+(i+1)+' in cm')+'</label><span></span>'+
         '<label>P1 (m)'+fieldFor('offset','',i,'Tür '+(i+1)+' · P1 in m')+'</label><label>P2 (m)'+fieldFor('endOffset','',i,'Tür '+(i+1)+' · P2 in m')+'</label>'+
         '<label>Anschlag<select data-door-key="hinge" data-index="'+i+'">'+choices([['left','Links'],['right','Rechts']],d.hinge)+'</select></label>'+
         '<label>Öffnung<select data-door-key="swing" data-index="'+i+'">'+choices([['in','Nach innen'],['out','Nach außen']],d.swing)+'</select></label></div>'+
         '<div class="floor-msg" id="doorError'+i+'">'+esc(doorWarning(s,d))+'</div><button class="primary" data-room-action="door-save" data-index="'+i+'">Tür speichern</button></details>').join('');
   }
   return (r.points.length?'<div id="wallLocator"></div><div class="room-wall-list">'+walls(r).map((p,i)=>panel(p,'wall',i)+
       '<div class="room-row"><label>Messmaß (m)'+fieldFor('length',p.length,i,label(r,i)+' in Metern')+'</label>'+
       '<button data-room-action="correct" data-index="'+i+'">Korrektur prüfen</button></div>'+
       (p.corrected?'<p>Übernommen · '+esc(p.corrected)+' m statt '+esc(p.length)+' m</p><button data-room-action="revert" data-index="'+i+'">Messmaß verwenden</button>':'')+'</details>').join('')+'</div>':'')+
     '<p>Die Skizze gibt die Richtung vor. Sobald alle Maße passen, erscheint der maßstäbliche Plan.</p>';
 }
 function view(){
   const r=current(),rooms=S.order.rooms||[];
   if(selectedId!==r?.id)select(r);
   if(r&&mode==='objects'&&!solve(r).valid)resetView();
   const header='<div class="room-title"><h1>Bodenbelag · Raummaß</h1></div>';

   if(!r)return header+'<button data-room-action="add">+ Raum</button>'+(S.orderDirty?'<button data-room-action="save">Änderungen speichern</button>':'')+'<div class="panel panelbody"><h2>Ersten Raum anlegen</h2><p>Raum benennen, Ecken einzeichnen, dann Wandlängen und Türen eintragen.</p><button class="primary" data-room-action="add">Raum anlegen</button></div>';
   const s=solve(r),btn=(key,txt,disable=false)=>'<button data-room-action="'+key+'" '+(disable?'disabled':'')+'>'+txt+'</button>';
   const i=rooms.indexOf(r);
   const fold=(key,name,count,disabled=false)=>
     '<button data-room-action="'+key+'" aria-expanded="'+(section===key)+'" '+(disabled?'disabled':'')+'>'+name+' ('+count+')</button>'+
     (section===key?'<div id="roomEditor">'+editor(r,s)+'</div>':'');
   return header+'<div class="room-row room-picker"><label>Raum wählen<select id="roomSelect">'+choices(rooms.map((q,i)=>[q.id,(i+1)+' · '+(q.name||'Ohne Namen')]),r.id)+'</select></label>'+
     '<label>Raumname<input id="roomName" value="'+esc(r.name)+'"></label>'+btn('photos','Raumfotos')+btn('remove','Raum löschen')+
     btn('add','+ Raum')+'</div>'+
     '<div class="room-layout"><section class="panel room-work"><div class="room-row room-tools">'+
     (!r.closed?btn('close','Form schließen',r.points.length<3)+btn('undo','Rückgängig',!steps.length):btn('reopen','Skizze korrigieren')+(mode==='objects'?btn('undo','Rückgängig',!steps.length):''))+
     '<button data-room-action="measures" aria-pressed="'+(showMeasures)+'">Maße anzeigen '+(showMeasures?'✓':'')+'</button>'+

     (!r.closed?'<select id="cornerSelect" '+(!showMeasures?'disabled':'')+' aria-label="Ecke wählen">'+choices([['-1','Ecke wählen'],...r.points.map((p,i)=>[String(i),'Ecke '+(i+1)])],String(corner))+'</select>'+
     btn('move',mode==='move'?'Abbrechen':'Versetzen',!showMeasures||corner<0)+btn('delete','Ecke löschen',!showMeasures||corner<0):'')+'</div>'+ 
     '<div id="sketchNote" role="status"></div>'+
     '<svg id="floorBoard" viewBox="0 0 800 540" role="group" aria-label="Raumgrundriss, Ecken und Wände antippen"></svg>'+
     '<div id="floorRefs"></div>'+
     '<div id="floorResult" aria-live="polite"></div></section>'+
     '<aside class="panel room-work"><div class="room-tabs">'+fold('walls','Wände',walls(r).length)+
     fold('doors','Türen',r.doors.length,!r.closed)+fold('objects','Objekte',r.objects?.length||0,!s.valid)+'</div></aside></div>'+
     '<div class="room-nav"><div>'+(i>0?btn('previous','← Zurück'):'')+'</div>'+
     '<div><button class="primary" data-room-action="save">Speichern</button><small id="floorSaved"></small></div>'+
     '<div>'+(i<rooms.length-1?btn('next','Nächster Raum →'):'')+'</div></div>';

 }
 function referencePrompt(r,s){
   const i=r.objects?.findIndex(o=>o.id===activeObject)??-1;
   if(i<0||!s.valid)return '';
   return positionData(r,s,r.objects[i],i).fields.filter(f=>f.alternatives?.length)
     .map(f=>'P'+f.n+' · '+f.alternatives.map(q=>'W'+(q.j+1)).join(' / ')+(f.id?'':' wählen')).join('   ');
 }
 function update(){
   const r=current();if(!r||!$('floorBoard'))return;
   const s=solve(r);
   document.querySelector('[data-room-action="objects"]').disabled=!s.valid;
   $('floorRefs').replaceChildren();
   $('floorBoard').classList.toggle('door-mode',mode==='doors');
   $('floorBoard').classList.toggle('object-mode',mode==='objects');
   $('floorBoard').innerHTML=canvas(r,s);
   fitBoard(r,$('floorBoard'));
   // SVG groups alone do not reliably stop browser panning on a door drag.
   if(['objects','doors'].includes(mode))$('floorBoard').addEventListener('touchstart',holdDoor,{passive:false});
   const undo=document.querySelector('[data-room-action="undo"]');
   if(undo)undo.disabled=!steps.length;

   for(const [i,o] of (r.objects||[]).entries()){
     const el=$('objStatus'+i);if(!el)continue;
     const msg=s.objects.issues.get(i);
     const card=el.closest('details');
     card.querySelector('summary').textContent=(o.name.trim()||'Objekt '+(i+1))+(msg?' · ! prüfen':'')+(o.draft?' · Entwurf':'')+(s.objects.overlap.has(i)?' · Überlappung':'');
     card.classList.toggle('room-invalid',!!msg);
     card.querySelector('[data-room-action="accept-object"]').disabled=!!msg;
     card.querySelector('[data-room-action="cancel-object"]').hidden=!o.draft;
     card.classList.toggle('obj-active',activeObject===o.id);
     if('refX' in o)updatePFields(r,o,i,card,positionData(r,s,o,i));
     el.classList.toggle('floor-msg',!!msg||s.objects.overlap.has(i));
     el.textContent=msg||('Fläche '+square(BigInt(mm(o.length))*BigInt(mm(o.width,true)))+(s.objects.overlap.has(i)?' · Überlappung':''));
   }
   if($('doorWall'))$('doorWall').value=r.points[chosenWall]?.id||'';
   const locator=$('wallLocator');
   if(locator&&walls(r).length){
     const pts=geometry(r,s),i=Math.min(chosenWall,walls(r).length-1);
     locator.innerHTML='<svg viewBox="0 0 800 540" aria-hidden="true"><polyline points="'+pts.map(pt).join(' ')+(r.closed?' '+pt(pts[0]):'')+'" stroke="#476676" stroke-width="10" fill="none"/><path d="M'+pt(pts[i])+'L'+pt(pts[(i+1)%pts.length])+'" stroke="#0067aa" stroke-width="32" stroke-linecap="round"/></svg><strong>'+esc(wallInfo(r,s,i))+'</strong>';
   }

   $('floorSaved').textContent=S.orderDirty?'Ungespeicherte Eingaben':'Gespeichert';
   $('floorResult').innerHTML=result(r,s);
   $('sketchNote').className=notice?'floor-msg':'';
   $('sketchNote').textContent=notice||(
     mode==='objects'?referencePrompt(r,s):
     mode==='move'?'Neue Lage der gewählten Ecke antippen. Nachbarwände bleiben rechtwinklig.':
     mode==='doors'?'Orange · vorläufige Lage':
     !r.closed&&!showMeasures?'Zum Zeichnen „Maße anzeigen“ einschalten.':
     !r.closed?(r.points.length<2?'Ecken der Reihe nach antippen. Wände rasten waagrecht oder senkrecht ein.':
       'Nächste Wand '+(axis(r.points.at(-2),r.points.at(-1))==='x'?'senkrecht':'waagrecht')+(showMeasures?' · Zum Schließen auf Ecke 1 tippen.':' · „Form schließen“ wählen.')):
     '');
   document.querySelectorAll('[data-room-input="length"]').forEach(el=>{
     const i=Number(el.dataset.index);el.setAttribute('aria-invalid',String(r.closed&&s.bad.has(i)));
     const panel=el.closest('details');
     panel.classList.toggle('room-invalid',s.bad.has(i));
     panel.classList.toggle('wall-active',chosenWall===i);
     panel.querySelector('summary').textContent=wallInfo(r,s,i);
     el.readOnly=!!r.points[i].corrected;
     const correction=panel.querySelector('[data-room-action="correct"]');
     correction.hidden=s.perimeter!==null&&exceedsTolerance(s);
     correction.disabled=correction.hidden||!r.closed||s.perimeter===null||!s[s.dir[i][0]];
   });
   r.doors.forEach((d,i)=>{if($('doorError'+i)){
     $('doorError'+i).textContent=doorWarning(s,d);
     const j=r.points.findIndex(p=>p.id===d.wall);
     const card=$('doorError'+i).closest('details');
     const {start,end}=doorPosition(d,s.lengths[j]);
     const first=card.querySelector('[data-room-input="offset"]'),last=card.querySelector('[data-room-input="endOffset"]');
     for(const [el,n,derived] of [[first,start,'endOffset' in d],[last,end,!('endOffset' in d)]]){
       if(document.activeElement!==el){
         el.value=derived?(!s.valid||n===null||n<0?'':decimal(n)):
           n===null?(el===last?d.endOffset:d.offset??d.offsetCm??''):decimal(n);
       }
       el.dataset.origin=derived&&el.value?'derived':el.value?'entered':'open';
       el.title=derived&&el.value?'Berechnet':'Eingabe';
     }
     card.querySelector('[data-room-action="door-save"]').disabled=s.doorErrors.has(d.id);
     $('doorError'+i).closest('details').classList.toggle('room-invalid',!!doorWarning(s,d));
     $('doorError'+i).closest('details').querySelector('summary').textContent='Tür '+(i+1)+' · W'+(j+1)+(doorWarning(s,d)?' · ! prüfen':' · '+cmValue(d,'width')+' cm');
   }});
 }
 function refresh(){
   const keys=['.room-layout>aside','.room-wall-list'];
   const y=keys.map(k=>document.querySelector(k)?.scrollTop||0);
   render();
   keys.forEach((k,i)=>{const el=document.querySelector(k);if(el)el.scrollTop=y[i];});
 }
 function dirty(){S.orderDirty=true;notice='';}
 function setPoint(r,i){
   if(r.closed)return;corner=i;notice='';mode=r.closed?'walls':'draw';refresh();
 }
 function pickWall(r,i){
   section='walls';expanded.add(r.points[i].id);chosenWall=i;corner=-1;mode='walls';notice='';refresh();
   const field=document.querySelector('[data-room-input="length"][data-index="'+i+'"]');
   field?.focus();field?.select();
 }
 function savedRoom(r){
   if(!r?.closed||typeof openedOrder!=='string')return;
   const o=JSON.parse(openedOrder);
   return o.id===S.order.id&&o.rooms?.find(a=>a.id===r.id&&a.closed);
 }
 function pendingDoor(r){
   const door=r.doors.find(d=>d.id===activeDoor);
   return door&&!savedRoom(r)?.doors.some(d=>d.id===door.id)?door:null;
 }
 function chooseDoorWall(r,i){
   if(!r.points[i])return;
   chosenWall=i;notice='';
   const d=pendingDoor(r);
   if(!d||d.wall===r.points[i].id)return update();
   d.wall=r.points[i].id;d.hint=.5;
   delete d.offset;delete d.endOffset;d.offsetCm='';
   dirty();refresh();
 }
 function addDoor(r,i,hint=.5){
   if(!r.closed||!r.points[i])return;
   chosenWall=i;corner=-1;showMeasures=true;
   r.doors.push({id:uuid(),wall:r.points[i].id,offsetCm:'',widthCm:'',hint,hinge:'left',swing:'in'});
   activeDoor=r.doors.at(-1).id;expanded.add(activeDoor);
   dirty();refresh();
   document.querySelectorAll('[data-room-input="width"]').item(r.doors.length-1)?.focus();
 }
 function removePoint(r,i){
   if(r.closed||i<0||!r.points[i])return;
   const pts=clone(r.points);
   if(r.doors.length||r.objects?.length){notice='Zuerst die Skizze abschließen und „Skizze korrigieren“ verwenden.';update();return;}
   if(i===0||i===pts.length-1){
     if((pts[i].length||i&&pts[i-1].length)&&!confirm('Ecke und angrenzendes Wandmaß entfernen?'))return;
     pts.splice(i,1);
     if(i&&pts.length){pts.at(-1).length='';delete pts.at(-1).corrected;}
   }else if(!shapeError(pts,true)&&!pts.some(p=>p.length)){
     if(!confirm('Ecke '+(i+1)+' löschen? Die Zeichnung beginnt danach mit der nächsten Ecke. Die übrigen Punkte behalten ihre Lage.'))return;
     const next=pts.slice(i+1).concat(pts.slice(0,i));pts.splice(0,pts.length,...next);
   }else{
     // An interior right angle cannot be dropped without reconnecting its neighbours.
     // Shift the adjacent segment parallel and merge the now collinear pair.
     const key=axis(pts[i],pts[i+1]);
     pts[i-1][key]=pts[i+1][key];
     pts.splice(i,1);
     for(let j=1;j<pts.length-1;){
       const a=pts[j-1],b=pts[j],c=pts[j+1];
       if(a.x===b.x&&b.x===c.x||a.y===b.y&&b.y===c.y)pts.splice(j,1);
       else j++;
     }
     const error=shapeError(pts,false);
     if(error){notice='Hier ist kein rechtwinkliger Anschluss möglich. Ecke zuerst versetzen.';update();return;}
     const changed=pts.map((p,j)=>{
       const k=r.points.findIndex(q=>q.id===p.id),q=r.points[k],n=r.points[k+1],z=pts[j+1];
       return p.x!==q.x||p.y!==q.y||z?.id!==n?.id||z?.x!==n?.x||z?.y!==n?.y;
     });
     if(!confirm('Ecke '+(i+1)+' löschen und vorherige Ecke versetzen? '+(r.points.length-pts.length)+' Eckpunkt(e) entfallen beim rechtwinkligen Anschluss. Betroffene Wandmaße werden entfernt.'))return;
     pts.forEach((p,j)=>{if(changed[j]){p.length='';delete p.corrected;}});
   }
   remember(r);r.points=pts;corner=-1;chosenWall=Math.max(0,pts.length-2);mode='draw';dirty();refresh();
 }
 async function reopen(r){
   if(!r.closed||!confirm('Skizze „'+r.name+'“ korrigieren? Alle Wandmaße einschließlich Korrekturen, alle Türen und alle Objekte samt Entwürfen dieses Raums werden gelöscht. Punkte, Raumname, Raumfotos und andere Räume bleiben erhalten. Der bisherige Stand bleibt im Verlauf. Diese Löschung kann nicht mit „Rückgängig“ aufgehoben werden. Jetzt löschen?'))return;
   if(S.orderDirty)await persist(false);
   const before=clone(S.order);
   r=current();
   for(const p of r.points){p.length='';delete p.corrected;}
   r.doors=[];r.objects=[];r.closed=false;
   try{await persist(false);}catch(error){S.order=before;refresh();throw error;}
   showMeasures=true;select(current());refresh();
 }
 function boardClick(e,r){
   if(suppressTap||focusGuide(e.target)||['doors','objects'].includes(mode)&&performance.now()<ignoreClick&&!e.target.closest('[data-wall]'))return;
   const svg=$('floorBoard'),pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   const x=Math.max(22,Math.min(778,Math.round(pos.x))),y=Math.max(22,Math.min(518,Math.round(pos.y)));
   const c=e.target.closest('[data-corner]'),w=e.target.closest('[data-wall]'),d=e.target.closest('[data-door]');
   if(savedRoom(r)&&!e.target.closest('[data-guide],[data-door-guide]')&&
      (d||e.target.closest('[data-object-id]')))return openElement(r,e.target);
   if(mode==='move'){
     if(r.closed)return;
     const copy=clone(r),error=move(copy,corner,x,y);if(error){notice=error;update();return;}
     remember(r);r.points=copy.points;mode='draw';dirty();refresh();return;
   }
   if(c&&r.closed){
     if(mode==='objects'&&activeObject){notice='Bezugswand nicht eindeutig. W-Nummer wählen.';update();}
     return;
   }
   if(c&&!r.closed){
     const i=Number(c.dataset.corner);
     if(!i&&!r.closed&&r.points.length>=3)return finish(r);
     setPoint(r,i);return;
   }
   if(d&&mode==='doors'){selectDoor(r,Number(d.dataset.door));return;}
   if(!r.closed){
     if(w&&showMeasures&&e.target.closest('[data-wall]')&&mode!=='draw')return pickWall(r,Number(w.dataset.wall));
     if(!showMeasures){notice='Zum Zeichnen „Maße anzeigen“ einschalten.';update();return;}
     const copy=clone(r),error=attach(copy,x,y);
     if(error){notice=error;update();return;}
     remember(r);r.points=copy.points;corner=-1;chosenWall=Math.max(0,r.points.length-2);dirty();refresh();return;
   }
   const pts=geometry(r,solve(r));
   const nearby=pts.map((a,i)=>{
     const b=pts[(i+1)%pts.length],dx=b.x-a.x,dy=b.y-a.y;
     const u=Math.max(0,Math.min(1,((pos.x-a.x)*dx+(pos.y-a.y)*dy)/(dx*dx+dy*dy)));
     return {i,u,dist:Math.hypot(pos.x-a.x-u*dx,pos.y-a.y-u*dy)};
   });
   const best=w?nearby[Number(w.dataset.wall)]:nearby.sort((a,b)=>a.dist-b.dist)[0];
   if(mode==='objects'){
     if(!w&&best.dist>24)return;
     const o=r.objects?.find(o=>o.id===activeObject);
     if(!o){notice='Zuerst ein Objekt öffnen.';update();return;}
     if(!w&&nearby[1].dist-best.dist<1){
       notice='Bezugswand nicht eindeutig. W-Nummer wählen.';update();return;
     }
     const k=axis(...ends(r,best.i))==='x'?'Y':'X',id=r.points[best.i].id;
     const field=positionData(r,solve(r),o,r.objects.indexOf(o)).fields.find(f=>f.walls.some(a=>a.id===id));
     if(field?.control||field?.alternatives?.length&&o['dist'+k]){
       if(!field.walls.some(a=>a.id===id&&a.q)){notice='Kein direkter Bezug zu dieser Wand.';update();return;}
       controlWalls.set(o,{...controlWalls.get(o),[field.n]:id});notice='';update();
       const el=$('p'+field.n+'-'+r.objects.indexOf(o));el?.focus();el?.select();return;
     }
     if(o.wall&&axis(...ends(r,r.points.findIndex(p=>p.id===o.wall)))===axis(...ends(r,best.i))){
       notice='Für einen Wechsel der gebundenen Wand die Lage im Objekt ändern.';update();return;
     }
     const ref=reference(r,solve(r),k.toLowerCase(),id);
     const input=()=>$('p'+pNumber(ref)+'-'+r.objects.indexOf(o));
     const rebind=!o.wall&&mm(o.width,true)===0&&axis(...ends(r,best.i))===(o.vertical?'y':'x');
     if(o['ref'+k]===id&&!rebind){notice='';update();input()?.focus();return;}
     if(o['dist'+k]&&!confirm('Bezugswand wechseln und Abstand neu eingeben?'))return;
     remember(r);editObject(o);convert(r,o);
     if(mm(o.width,true)===0&&axis(...ends(r,best.i))===(o.vertical?'y':'x'))bindWall(r,o,id);
     else{o['ref'+k]=id;o['dist'+k]='';}
     dirty();refresh();input()?.focus();return;
   }
   if(!w&&best.dist>35){notice='Bitte eine Wand oder Ecke antippen.';update();return;}
   if(mode==='doors'&&!w&&nearby[1].dist-best.dist<1){notice='Wand nicht eindeutig. W-Nummer wählen.';update();return;}
   if(mode==='doors'){chooseDoorWall(r,best.i);}else pickWall(r,best.i);
 }
 function finish(r){
   if(r.closed)return;
   const error=close(r);if(error){notice=error;update();return;}
   dirty();select(r);refresh();
 }
 function correct(r,i){
   const p=r.points[i],q=suggestion(r,i);
   chosenWall=i;notice='';update();
   if(!q.value){alert(q.reason);return;}
   if(q.reason){alert(q.reason);return;}
   const dlg=$('wallCorrection'),original=p.length;
   $('wallQuestion').textContent='Wand W'+(i+1)+' korrigieren?';
   const format=n=>(n/1000).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:3})+' m';
   // The displayed delta refers to the original measurement, even on a second proposal.
   const delta=q.n-mm(original);
   const values=[format(mm(original)),format(q.n),(delta>0?'+':delta<0?'−':'')+format(Math.abs(delta))];
   dlg.querySelectorAll('dd').forEach((el,j)=>el.textContent=values[j]);
   dlg.returnValue='cancel';
   dlg.onclose=()=>{
     if(dlg.returnValue!=='apply'||current()!==r||r.points[i]!==p||p.length!==original)return;
     const check=suggestion(r,i);
     if(check.reason||check.value!==q.value)return;
     p.corrected=q.value;syncDoorOffsets(r);dirty();refresh();
   };
   dlg.showModal();
 }
 function selectDoor(r,i){
   const d=r.doors[i];if(!d)return;
   chosenWall=r.points.findIndex(p=>p.id===d.wall);activeDoor=d.id;expanded.add(d.id);notice='';refresh();
   document.querySelector('summary[data-select="door"][data-index="'+i+'"]')?.focus({preventScroll:true});
 }
 function holdDoor(e){
   if(e.cancelable&&e.touches.length===1&&e.target.closest(mode==='objects'?'[data-object-id]':'[data-door]'))e.preventDefault();
 }
 function doorPointer(e){
   const board=$('floorBoard');
   if(!board||S.view!=='rooms'||S.busy||mode!=='doors'||!e.isPrimary)return;
   const r=current(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(board.getScreenCTM().inverse());
   if(e.type==='pointerdown'){
     const node=e.target.closest('[data-door]');if(!node||e.button!==0)return;
     const i=Number(node.dataset.door),d=r.doors[i],s=solve(r),pts=geometry(r,s);
     if(savedRoom(r)&&activeDoor!==d.id)return;
     const j=r.points.findIndex(q=>q.id===d.wall),a=pts[j],b=pts[(j+1)%pts.length];
     const dx=b.x-a.x,dy=b.y-a.y,range=s.ranges.get(j)?.find(t=>t.d===d);
     const half=s.valid&&doorMM(d,'width')<=s.lengths[j]?doorMM(d,'width')/s.lengths[j]/2:0;
     const at=range&&s.valid?(range.start+range.end)/2/s.lengths[j]:Math.max(half,Math.min(1-half,d.hint));
     doorDrag={id:e.pointerId,p,i,j,pts,centre:{x:a.x+dx*at,y:a.y+dy*at}};
     board.setPointerCapture(e.pointerId);return;
   }
   if(!doorDrag||e.pointerId!==doorDrag.id)return;
   const {i,j,pts,centre,p:start}=doorDrag;
   const dx=p.x-start.x,dy=p.y-start.y,moved=Math.hypot(dx,dy)*board.getScreenCTM().a>5;
   const nearest=pts.map((a,index)=>{
     const b=pts[(index+1)%pts.length],u=b.x-a.x,v=b.y-a.y;
     const x=centre.x+dx-a.x,y=centre.y+dy-a.y;
     const hint=Math.max(0,Math.min(1,(x*u+y*v)/(u*u+v*v)));
     return {index,hint,gap:Math.hypot(x-u*hint,y-v*hint)};
   }).sort((a,b)=>a.gap-b.gap);
   const best=nearest[0],ambiguous=nearest[1].gap-best.gap<2;
   const target=ambiguous?nearest.find(q=>q.index===j):best;
   const d=r.doors[i],rough={...d,wall:r.points[target.index].id,hint:target.hint,offsetCm:''};
   delete rough.offset;delete rough.endOffset;
   if(e.type==='pointermove'){
     if(moved){
       const preview={...r,doors:r.doors.slice()};preview.doors[i]=rough;
       $('floorRefs').replaceChildren();board.innerHTML=canvas(preview,solve(preview));
     }
     return;
   }
   doorDrag=null;
   if(e.type==='pointercancel'){update();return;}
   ignoreClick=performance.now()+250;
   if(moved){
     if(ambiguous&&target.gap-best.gap>=2){notice='Wand nicht eindeutig. W-Nummer wählen.';update();return;}
     if((d.offset||d.offsetCm||d.endOffset)&&!confirm('Tür verschieben und Abstand neu einmessen?')){update();return;}
     r.doors[i]=rough;dirty();
   }
   selectDoor(r,i);
 }
 function add(){
   const list=S.order.rooms??=[],room=fresh('Raum '+(list.length+1));
   list.push(room);showMeasures=true;select(room);dirty();refresh();$('roomName').select();
 }
 function focusGuide(target){
   const guide=target.closest('[data-guide],[data-door-guide]');
   if(!guide)return false;
   const r=current(),p=guide.dataset.guide;
   const input=p?$('p'+p.slice(1)+'-'+r.objects.findIndex(o=>o.id===activeObject)):
     document.querySelector('[data-room-input="'+(guide.dataset.doorGuide==='P1'?'offset':'endOffset')+'"][data-index="'+r.doors.findIndex(d=>d.id===activeDoor)+'"]');
   if(input){input.focus();input.select();}
   return true;
 }
 // The viewport is transient. Drawing coordinates, hints and measured millimetres stay untouched.
 const fingers=new Map();
 function openElement(r,target){
   const node=target.closest('[data-door],[data-object-id],[data-wall],[data-edge]');
   if(!node||!r.closed)return;
   const {door,objectId,wall,edge}=node.dataset;
   expanded.clear();activeObject=activeDoor='';notice='';corner=-1;showMeasures=true;
   if(door!=null){mode=section='doors';selectDoor(r,Number(door));}
   else if(objectId!=null&&solve(r).valid){
     mode=section='objects';activeObject=r.objects[Number(objectId)].id;
     expanded.add(activeObject);refresh();
     const panel=document.querySelector('summary[data-select="obj-card"][data-index="'+objectId+'"]');
     panel?.focus({preventScroll:true});
   }else if(wall!=null||edge!=null)pickWall(r,Number(wall??edge));
   const card=document.querySelector('.room-layout aside details[open]'),aside=card?.closest('aside');
   if(aside&&aside.scrollHeight>aside.clientHeight)aside.scrollTop+=card.getBoundingClientRect().top-aside.getBoundingClientRect().top-10;
 }
 let frame,zoom=1,centre,pinch,suppressTap=false,drawTap,panned=false;
 function resetZoom(){
   zoom=1;panned=false;centre=pinch=null;fingers.clear();suppressTap=false;drawTap=null;
 }
 function showFrame(board){
   const w=frame.w/zoom,h=frame.h/zoom;
   const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
   const x=clamp(centre.x-w/2,frame.x-w*.45,frame.x+frame.w-w*.55);
   const y=clamp(centre.y-h/2,frame.y-h*.45,frame.y+frame.h-h*.55);
   centre={x:x+w/2,y:y+h/2};
   board.setAttribute('viewBox',[x,y,w,h].join(' '));
 }
 function fitBoard(r,board){
   // Keep the entire drawing area while tracing. Fit closed plans including leader lines and door arcs.
   const b=r.closed?board.querySelector('#roomInk').getBBox():null;
   frame=b&&b.width&&b.height?{x:b.x-9,y:b.y-9,w:b.width+18,h:b.height+18}:{x:0,y:0,w:800,h:540};
   if(!centre||zoom===1&&!panned)centre={x:frame.x+frame.w/2,y:frame.y+frame.h/2};
   showFrame(board);
 }
 function touchZoom(e){
   if(e.pointerType!=='touch')return;
   const board=$('floorBoard');
   if(!board||S.view!=='rooms')return;
   const id=e.pointerId,down=e.type==='pointerdown';
   if(down){
     if(!board.contains(e.target)||S.busy)return;
     if(!fingers.size){
       suppressTap=false;
       const r=current(),target=e.target,stored=!!savedRoom(r);
       const obj=target.closest('[data-object-id]'),door=target.closest('[data-door]');
       const movable=mode==='objects'&&obj&&(!stored||activeObject===r.objects[obj.dataset.objectId].id)
         ||mode==='doors'&&door&&(!stored||activeDoor===r.doors[door.dataset.door].id);
       drawTap=movable?null:{id,x:e.clientX,y:e.clientY,last:e.clientY,target,stored,start:performance.now()};
     }else drawTap=null;
   }else if(!fingers.has(id))return;
   if(!pinch&&drawTap?.id===id&&e.type==='pointermove'){
     const tap=drawTap;
     if(Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>7)tap.moved=true;
     if(tap.moved){window.scrollBy(0,tap.last-e.clientY);tap.last=e.clientY;suppressTap=true;}
   }
   if(e.type==='pointerup'||e.type==='pointercancel'){
     fingers.delete(id);
     // A touch release can arrive without a compatibility click after scrolling or dragging.
     if(!pinch&&drawTap?.id===id){
       const tap=drawTap;drawTap=null;
       if(e.type==='pointerup'&&!tap.moved&&!S.busy&&board.contains(tap.target)&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<8){
         const r=current(),target=tap.target,wall=target.closest('[data-wall],[data-edge]');
         const guide=target.closest('[data-guide],[data-door-guide]');
         if(tap.stored&&!guide&&performance.now()-tap.start>=480)openElement(r,target);
         else if(!tap.stored||guide||wall&&(mode==='doors'&&pendingDoor(r)||mode==='objects'&&activeObject))
           boardClick({target,clientX:e.clientX,clientY:e.clientY},r);
       }
       suppressTap=true;e.stopImmediatePropagation();return;
     }
     if(!pinch)return;
     if(!fingers.size)pinch=null;
     e.stopImmediatePropagation();return;
   }
   fingers.set(id,{x:e.clientX,y:e.clientY});
   if(fingers.size===2){
     const [a,b]=fingers.values(),distance=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
     const mid=new DOMPoint((a.x+b.x)/2,(a.y+b.y)/2);
     if(down){
       drag=doorDrag=null;suppressTap=true;
       for(const key of fingers.keys())board.setPointerCapture(key);
       update();
       const m=board.getScreenCTM();
       pinch={distance,zoom,anchor:mid.matrixTransform(m.inverse()),scale:m.a/zoom};
     }else if(pinch){
       const box=board.getBoundingClientRect();
       zoom=Math.min(5,Math.max(1,pinch.zoom*distance/pinch.distance));
       centre={x:pinch.anchor.x-(mid.x-box.left-box.width/2)/(pinch.scale*zoom),
               y:pinch.anchor.y-(mid.y-box.top-box.height/2)/(pinch.scale*zoom)};
       panned=true;showFrame(board);
     }
   }
   if(pinch){e.preventDefault();e.stopImmediatePropagation();}
 }
 function bind(){
   let resize;
   window.addEventListener('resize',()=>{
     cancelAnimationFrame(resize);
     resize=requestAnimationFrame(()=>{
       if(S.view==='rooms'&&!section&&!pinch&&current()?.closed)update();
     });
   });
   for(const key of ['pointerdown','pointermove','pointerup','pointercancel'])document.addEventListener(key,touchZoom,{capture:true,passive:false});
   document.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch')suppressTap=false;},true);
   document.addEventListener('keydown',e=>{
     if(S.view!=='rooms'||S.busy||!['Enter',' '].includes(e.key))return;
     if(focusGuide(e.target))e.preventDefault();
     else if(e.target.closest('#floorBoard')&&current().closed){
       e.preventDefault();
       if(e.target.dataset.wall!=null&&mode==='doors'&&pendingDoor(current()))chooseDoorWall(current(),Number(e.target.dataset.wall));
       else openElement(current(),e.target);
     }
   });
   for(const key of ['pointerdown','pointermove','pointerup','pointercancel']){document.addEventListener(key,pointer);document.addEventListener(key,doorPointer);}
   document.addEventListener('focusout',()=>{lastField=null;});
   document.addEventListener('input',objectInput);
   document.addEventListener('change',objectInput);
   document.addEventListener('focusin',e=>{
     if(S.view!=='rooms'||!e.target.matches('[data-room-input="length"],summary[data-select="wall"]'))return;
     chosenWall=Number(e.target.dataset.index);notice='';update();
   });
   document.addEventListener('click',e=>{
     if(S.view!=='rooms'||S.busy)return;
     const r=current(),btn=e.target.closest('[data-room-action]');
     if(e.target.closest('#floorBoard'))return boardClick(e,r);
     const summary=e.target.closest('summary[data-select]');
      if(summary){
        const panel=summary.closest('details'),id=panel.dataset.fold;
        if(panel.open)expanded.delete(id);else expanded.add(id);
        if(summary.dataset.select==='door'){activeDoor=panel.open?'':id;update();}
        if(summary.dataset.select==='obj-card'){activeObject=panel.open?'':id;update();}
        if(summary.dataset.select==='wall'){chosenWall=Number(summary.dataset.index);update();}
        return;
      }
      if(!btn||btn.disabled)return;
     const action=btn.dataset.roomAction,i=Number(btn.dataset.index);
     if(action==='add')return add();
     if(action==='save')return run(async()=>{await persist(false);if(mode==='doors'){expanded.delete(activeDoor);activeDoor='';}refresh();toast('Raumaufmaß gespeichert.');});
     if(!r)return;
     switch(action){
       case 'photos':return run(async()=>{
         if(S.orderDirty){
           if(!confirm('Aufmaß vor dem Öffnen der Raumfotos speichern?'))return;
           await persist(false);refresh();
         }
         await openPhotos(current());
       });
       case 'remove':return run(async()=>{
         if((await transact()).photos?.some(p=>p.order_id===S.order.id&&p.room_id===r.id)){
           notice='Raum mit zugeordneten Fotos bleibt zum Schutz der Bilder erhalten.';update();return;
         }
         if(!confirm('„'+r.name+'“ mit allen Maßen, Objekten und Türen aus diesem Angebot entfernen?'))return;
         S.order.rooms=S.order.rooms.filter(q=>q!==r);select(current());dirty();refresh();});

       case 'undo':return back(r);
       case 'reopen':return run(()=>reopen(r));
       case 'close':return finish(r);
       case 'delete':return removePoint(r,corner);
       case 'previous':case 'next':{
         const list=S.order.rooms,target=list[list.indexOf(r)+(action==='next'?1:-1)];
         if(target){select(target);refresh();}
         return;
       }

       case 'measures':showMeasures=!showMeasures;corner=-1;if(mode==='move')mode=r.closed?'walls':'draw';notice='';break;
       case 'move':if(r.closed)return;mode=mode==='move'?(r.closed?'walls':'draw'):'move';notice='';break;
       case 'correct':return correct(r,i);
       case 'revert':if(!confirm('Das ursprüngliche Messmaß wieder verwenden?'))return;
         delete r.points[i].corrected;syncDoorOffsets(r);chosenWall=i;dirty();break;
       case 'wall':return pickWall(r,i);
       case 'add-object':case 'remove-object':case 'rotate':case 'convert':case 'accept-object':case 'cancel-object':
         return objectClick(r,i,action);
       case 'objects':case 'doors':case 'walls':
         ignoreClick=0;expanded.clear();activeObject=activeDoor='';
         section=section===action?'':action;mode=section||(r.closed?'walls':'draw');corner=-1;notice='';break;
       case 'door-save':return run(async()=>{
         const d=r.doors[i];if(!d||solve(r).doorErrors.has(d.id))return;
         await persist(false);expanded.delete(d.id);activeDoor='';refresh();
       });
       case 'door-add':return addDoor(r,chosenWall);
       case 'door-remove':if(!confirm('Tür '+(i+1)+' entfernen?'))return;
         r.doors.splice(i,1);dirty();break;
     }
     refresh();
   });
   document.addEventListener('input',e=>{
     if(S.view!=='rooms')return;
     const el=e.target,r=current(),key=el.dataset.roomInput,i=Number(el.dataset.index);
     if(el.id==='roomName'){r.name=el.value;$('roomSelect').selectedOptions[0].textContent=(S.order.rooms.indexOf(r)+1)+' · '+(r.name||'Ohne Namen');}
     else if(key==='length'){if(!r.closed)remember(r,el);r.points[i].length=el.value;chosenWall=i;}
     else if(['width','offset','endOffset'].includes(key)){
       const d=r.doors[i];activeDoor=d.id;
       if(key==='width'){d.widthCm=el.value;delete d.width;}
       if(key==='offset'){
         delete d.endOffset;
         const n=mm(el.value,true);
         if(n===null){delete d.offsetCm;d.offset=el.value;}
         else{delete d.offset;d.offsetCm=String(n/10).replace('.',',');}
       }
       if(key==='endOffset')d.endOffset=el.value;
     }else return;
     syncDoorOffsets(r);dirty();update();
   });
   document.addEventListener('change',e=>{
     if(S.view!=='rooms')return;
     const el=e.target,r=current(),key=el.dataset.doorKey;
     if(el.id==='roomSelect'){
       select(S.order.rooms.find(q=>q.id===el.value));refresh();
       const active=document.querySelector('.room-wall.wall-active');
       if(active){
         const holder=innerWidth>1000?active.closest('aside'):active.parentNode;
         holder.scrollTop+=active.getBoundingClientRect().top-holder.getBoundingClientRect().top-10;
       }
     }
     if(el.id==='cornerSelect')setPoint(r,Number(el.value));
     if(el.id==='doorWall')return chooseDoorWall(r,r.points.findIndex(p=>p.id===el.value));
     if(key){
       const door=r.doors[Number(el.dataset.index)];
       if(key==='wall'){
         if(!savedRoom(r)?.doors.some(d=>d.id===door.id)){activeDoor=door.id;return chooseDoorWall(r,r.points.findIndex(p=>p.id===el.value));}
         if(!confirm('Tür an die gewählte Wand verschieben? Die Abstände bitte prüfen.')){el.value=door.wall;return;}
         door.hint=.5;
       }
       door[key]=el.value;activeDoor=door.id;syncDoorOffsets(r);chosenWall=r.points.findIndex(p=>p.id===door.wall);dirty();update();
     }
   });
 }
 if(typeof document!=='undefined')bind();
 return {add,hasFloor,onlyFloor,validate,shapeError,solve,suggestion,doorMM,attach,close,view,update,select,geometry,forgetSteps,resetView};
})();
