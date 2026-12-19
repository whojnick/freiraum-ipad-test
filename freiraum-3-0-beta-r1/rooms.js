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
   const b={},refs=[],lines=[];
   for(const key of ['x','y']){
     const K=key.toUpperCase(),size=(key==='x')!==o.vertical?l:w;
     const ref=reference(r,s,key,o['ref'+K]),d=mm(o['dist'+K],true);
     b[key]=ref&&d!==null?ref.a[key]+ref.sign*d-(ref.sign<0?size:0):Math.round(centre[key]-size/2);
     b[K]=b[key]+size;
     if(ref)refs.push(ref);
   }
   for(const ref of refs){
     const q=measureLine(r,s,o,b,ref);
     if(q.error||(q.end[ref.key]-q.start[ref.key])*ref.sign<0)continue;
     // A dashed guide has no numerical label until that axis is measured.
     if(mm(o['dist'+ref.key.toUpperCase()],true)===null)q.d=null;
     lines.push(q);
   }
   return {b,lines};
 }
 function measured(r,s,o,l,w){
   const dims={x:o.vertical?w:l,y:o.vertical?l:w},b={},lines=[];
   const refs=['x','y'].map(k=>reference(r,s,k,o['ref'+k.toUpperCase()]));
   if(!refs.every(Boolean))return {error:'Je eine senkrechte und waagrechte Bezugswand wählen.'};
   for(const ref of refs){
     const {key,a,sign}=ref,K=key.toUpperCase(),d=mm(o['dist'+K],true);
     if(d===null)return {error:'Beide Abstände ab null in Metern eintragen.'};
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
   const previews=new Map(),boxes=[],issues=new Map(),overlap=new Set(),contacts=[],items=r.objects||[];
   const poly=s.actual;
   const origin=s.valid?{x:Math.min(...poly.map(p=>p.x)),y:Math.min(...poly.map(p=>p.y))}:null;
   for(const [i,item] of items.entries()){
     const l=mm(item.length),w=mm(item.width,true);
     const fail=m=>issues.set(i,m);
     if(!s.valid){fail('Zuerst Grundriss und Wandmaße prüfen.');continue;}
     if(l===null||w===null){fail('Länge größer null und Breite ab null in m eingeben.');continue;}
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
   return {previews,boxes,issues,overlap,shared,contacts,total,deduction,net:deduction===null?null:s.area-deduction};
 }
 function square(v){
   return v===null?'offen':(v/1000000n).toLocaleString('de-AT')+(','+String(v%1000000n).padStart(6,'0')).replace(/0+$/,'').replace(/,$/,'')+' m²';
 }
 function differences(s){
   if(s.perimeter===null||!s.x&&!s.y)return '';
   const m=n=>meters(n)+(n%1000?'':',0');
   const group=(k,sign)=>{
     const ids=s.dir.map(([axis,d],i)=>axis===k&&d===sign?i:-1).filter(i=>i>=0);
     const values=ids.map(i=>s.lengths[i]);
     return '('+ids.map(i=>'W'+(i+1)).join(' + ')+') '+values.map(m).join(' + ')+(values.length>1?' = '+m(values.reduce((a,b)=>a+b,0)):'')+' m';
   };
   return '<div class="room-math balance">'+['x','y'].filter(k=>s[k]).map(k=>
     '<div><strong>'+(k==='x'?'Horizontale':'Vertikale')+' Strecken</strong><br>'+group(k,1)+'<br>'+group(k,-1)+'<br>Differenz = '+m(Math.abs(s[k]))+' m</div>').join('')+'</div>';
 }
 function solve(r){
   const bad=new Set(),errors=[],doorErrors=new Map(),ranges=new Map();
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
     if(x||y)fail('Grundriss schließt nicht. Umfang aus den Wandmaßen, Fläche offen. Bitte nachmessen. Die Differenz weist keiner bestimmten Wand einen Fehler zu.');
     if(!errors.length){
       const issue=shapeError(actual,true);
       if(issue)fail(issue+' Fläche offen.');
     }
   }
   const mark=(d,s)=>doorErrors.set(d.id,s);
   for(const d of r.doors){
     const i=wall.findIndex(p=>p.id===d.wall),w=doorMM(d,'width'),a=doorMM(d,'offset');
     if(w===null||a===null){mark(d,'Breite größer null, Abstand ab null. In cm mit höchstens einer Nachkommastelle.');continue;}
     if(lengths[i]==null){mark(d,'Wandmaß fehlt.');continue;}
     if(a+w>lengths[i]){mark(d,'Die Tür reicht über Wand '+(i+1)+' hinaus.');continue;}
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
   const s={valid,actual,bad,errors,ranges,doorErrors,clockwise:twice>0n,lengths,
     area,dir,sums,x,y,perimeter:complete?perimeter:null,trim:complete&&!doorErrors.size?perimeter-openings:null,openings};
   s.objects=calculateObjects(r,s);return s;
 }
 function suggestion(r,i){
   const s=solve(r);
   if(s.perimeter===null||!s.dir[i])return {reason:'Zuerst alle Wände gültig bemaßen und die Skizze schließen.'};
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
 let showMeasures=true;
 let cleanPlan=false,listHidden=false;
 const expanded=new Set(),preferences=new Map();
 let selectedId='',corner=-1,mode='draw',notice='',chosenWall=0;
 function current(){
   const rooms=S.order.rooms||[];
   return rooms.find(r=>r.id===selectedId)||rooms[0];
 }
 function select(r){
   if(selectedId&&selectedId!==r?.id)preferences.set(selectedId,{chosenWall,mode});
   const pref=selectedId===r?.id?{chosenWall,mode}:preferences.get(r?.id);
   forgetSteps();expanded.clear();activeObject='';cleanPlan=listHidden=false;
   selectedId=r?.id||'';corner=-1;chosenWall=Math.min(pref?.chosenWall||0,Math.max(0,(r?.points.length||0)-1));notice='';mode=r?.closed?(['doors','objects'].includes(pref?.mode)?pref.mode:'walls'):'draw';
 }
 const label=(r,i)=>'Wand '+(i+1)+' · E'+(i+1)+' → E'+((i+1)%r.points.length+1);
 const pt=p=>p.x+','+p.y;
 function geometry(r,s){
   const exact=s.valid&&mode!=='move';
   if(!exact)return r.points;
   const x=s.actual.map(p=>p.x),y=s.actual.map(p=>p.y);
   const x0=Math.min(...x),x1=Math.max(...x),y0=Math.min(...y),y1=Math.max(...y);
   let gap=0;
   for(const d of r.doors)if(d.swing==='out'&&!s.doorErrors.has(d.id))gap=Math.max(gap,doorMM(d,'width'));
   const zoom=Math.min(642/(x1-x0+2*gap),406/(y1-y0+2*gap));
   return s.actual.map(p=>({x:400+(p.x-(x1+x0)/2)*zoom,y:270+(p.y-(y1+y0)/2)*zoom}));
 }
 function doors(r,s,pts){
   let svg='';
   for(const [i,d] of r.doors.entries()){
     const j=r.points.findIndex(p=>p.id===d.wall);
     const a=pts[j],b=pts[(j+1)%pts.length],x=b.x-a.x,y=b.y-a.y;
     const at=v=>({x:a.x+x*v,y:a.y+y*v});
     const range=s.ranges.get(j)?.find(t=>t.d===d);
     if(!range||s.doorErrors.has(d.id)||!s.valid||mode==='move'){
       const q=at(d.hint);
       svg+='<circle cx="'+q.x+'" cy="'+q.y+'" r="10" fill="#ae5316"><title>Tür '+(i+1)+' · ungefähre Lage</title></circle>';continue;
     }
     const one=at(range.start/s.lengths[j]),two=at(range.end/s.lengths[j]);
     // Left / right viewed from the room, irrespective of the order of the corners.
     const hingeAtStart=(d.hinge==='left')===s.clockwise;
     const h=hingeAtStart?one:two,v=hingeAtStart?two:one;
     const sign=(s.clockwise?1:-1)*(d.swing==='in'?1:-1);
     const open={x:h.x-(two.y-one.y)*sign,y:h.y+(two.x-one.x)*sign};
     const radius=Math.hypot(v.x-h.x,v.y-h.y);
     svg+='<g class="door-symbol" data-door="'+i+'"><title>Tür '+(i+1)+' · '+(d.hinge==='left'?'links':'rechts')+' · '+(d.swing==='in'?'innen':'außen')+'</title>'+
       '<path d="M'+pt(h)+' L'+pt(v)+'" stroke="#fff" stroke-width="9"/>'+
       '<path d="M'+pt(v)+' A'+radius+' '+radius+' 0 0 '+((hingeAtStart?sign:-sign)>0?1:0)+' '+pt(open)+'" stroke="#10745f" stroke-dasharray="5 3" stroke-width="2" fill="none"/>'+
       '<path d="M'+pt(h)+' L'+pt(open)+'" stroke="#086451" stroke-width="4"/><circle cx="'+h.x+'" cy="'+h.y+'" r="4" fill="#086451"/></g>';
   }
   return svg;
 }
 function canvas(r,s){
   const pts=geometry(r,s),exact=s.valid&&mode!=='move';
   const poly=pts.map(pt).join(' ');
   let svg='<defs><pattern id="floorGrid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="#dbe5ea" stroke-width="1.3"/></pattern></defs><rect width="800" height="540" fill="url(#floorGrid)"/>';
   if(cleanPlan)svg='';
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
   if(!cleanPlan&&showMeasures)pts.forEach((p,i)=>{
     const near=pts.find((v,j)=>j!==i&&Math.hypot(v.x-p.x,v.y-p.y)<29);
     const anchor=near?{x:p.x+Math.sign(p.x-near.x)*15,y:p.y+Math.sign(p.y-near.y)*15}:p;
     const q=place(anchor,11,11,1,0,true)||p;
     if(q.x!==p.x||q.y!==p.y){
       lead(p,q,'#224254');
       leaders.push('<circle cx="'+p.x+'" cy="'+p.y+'" r="3" fill="#224254"/>');
     }
     corners.push('<g data-corner="'+i+'" transform="translate('+pt(q)+')"><title>Ecke '+(i+1)+'</title><circle r="20" fill="transparent"/><circle r="11" fill="'+(corner===i?'#e6dd43':!i&&!r.closed?'#137356':'#fff')+'" stroke="#224254" stroke-width="2"/><text y="4.5" text-anchor="middle" font-size="13" font-weight="700" fill="'+(!i&&!r.closed&&corner!==i?'white':'#192327')+'">'+(i+1)+'</text></g>');
   });
   const tags=walls(r).map((wall,i)=>{
     const a=pts[i],b=pts[(i+1)%pts.length],active=!cleanPlan&&chosenWall===i;
     const color=active?'#075f9c':s.bad.has(i)?'#904313':'#15584b';
     const path='M'+pt(a)+'L'+pt(b);
     if(active)svg+='<path d="'+path+'" stroke="#ffc953" stroke-width="16" stroke-linecap="round"/>';
     svg+='<path d="'+path+'" stroke="'+color+'" stroke-width="'+(active?8:5)+'" '+(s.bad.has(i)?'stroke-dasharray="10 5"':'')+' stroke-linecap="round"/>';
     const vertical=a.x===b.x,mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
     edges.push({...mid,w:Math.abs(b.x-a.x)/2+5,h:Math.abs(b.y-a.y)/2+5});
     const clockwise=exact?s.clockwise:r.closed?signedArea2(pts)>0n:true;
     const out=(clockwise?1:-1)*(vertical?Math.sign(b.y-a.y):-Math.sign(b.x-a.x));
     const val=s.lengths[i],state=val===null?(wall.length?'!':'?'):wall.corrected?'K':'✓';
     const value=showMeasures&&val!==null?' '+meters(val)+' m':'';
     return {i,active,color,vertical,mid,out,state,value};
   });
   svg+=objectDrawing(r,s,pts)+doors(r,s,pts);
   if(cleanPlan)return svg;
   if(!pts.length)svg+='<text x="400" y="258" text-anchor="middle" fill="#324d5d" font-size="24" font-weight="600">Erste Ecke antippen</text><text x="400" y="294" text-anchor="middle" fill="#52636c" font-size="19">Danach den Raum entlang der Wände skizzieren.</text>';
   for(const {i,active,color,vertical,mid,out,state,value} of tags){
     const id='W'+(i+1),width=29+id.length*11+value.length*8;
     const q=place(mid,vertical?14:width/2,vertical?width/2:14,vertical?out:0,vertical?0:out);
     if(!q){
       const ref=document.createElement('button');ref.textContent=id+value+' '+state;
       ref.dataset.index=i;ref.dataset.roomAction='wall';$('floorRefs').append(ref);continue;
     }
     lead(mid,q,color);
     if(active)leaders.push('<path d="M'+pt(mid)+'L'+pt(q)+'" stroke="#075f9c" stroke-width="3" pointer-events="none"/>');
     labels.push('<g data-wall="'+i+'" transform="translate('+pt(q)+') rotate('+(vertical?-90:0)+')"><rect x="'+(-width/2)+'" y="-14" width="'+width+'" height="28" rx="6" fill="'+(active?color:'#fff')+'" stroke="'+color+'" stroke-width="'+(active?3:1)+'"/><text text-anchor="middle" y="5" font-size="16" font-weight="700" fill="'+(active?'white':color)+'">'+id+'<tspan font-size="14" font-weight="600">'+value+' '+state+'</tspan></text></g>');
   }
   return svg+leaders.join('')+labels.join('')+corners.join('');
 }
 function result(r,s){
   const o=s.objects;
   const metric=(k,v)=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>';
   const warn=m=>'<p class="floor-msg">'+esc(m)+'</p>';
   const contact=o.contacts.map(([j,v])=>'W'+(j+1)+' '+meters(v)+' m').join(', ');
   return '<div class="room-results">'+metric('Brutto-Raumfläche',square(s.area))+metric('Objektabzug',square(o.deduction))+metric('Verbleibende Fläche',square(o.net))+
     metric('Umfang',s.perimeter!==null?meters(s.perimeter)+' lfm':'offen')+
     metric('Zierleisten',s.trim!==null?meters(s.trim)+' lfm':'offen')+'</div>'+
     (r.objects?.some(o=>o.draft)?warn('Vorschau mit Objektentwurf. Beim Speichern oder Verlassen bleibt der Entwurf erhalten. Mit „Objekt speichern“ abschließen.'):'')+
     (s.errors.length?warn(s.errors.join(' ')):'')+differences(s)+
     (s.doorErrors.size?warn('Türmaße prüfen. Zierleistenlänge noch offen.'):'')+
     [...o.issues].map(([i,m])=>warn('Objekt '+(i+1)+' · '+m)).join('')+
     (o.overlap.size?warn([...o.overlap].map(i=>'O'+(i+1)).join(', ')+' überlappen. Gemeinsame Fläche zählt nur einmal.'):'')+
     (o.shared?warn('Gemeinsame Wandstrecken von Objekten oder Türen zählen nur einmal.'):'')+
     (s.perimeter!==null?'<div class="room-math">Umfang = Summe aller Wände'+(s.trim===null?'':'. Zierleisten = '+meters(s.perimeter)+' m − '+meters(s.openings)+' m Türen'+
       (r.objects?.length?' − '+meters(o.total)+' m zusätzliche Wandauflage'+(contact?' ('+contact+')':''):'')+', ohne Verschnitt.')+'</div>':'');
 }
 function fieldFor(k,v,i,what){
   return '<input aria-label="'+what+'" data-room-input="'+k+'" data-index="'+i+'" inputmode="decimal" type="text" autocomplete="off" placeholder="'+(k==='length'?'m':'cm')+'" value="'+esc(v)+'">';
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
     '<p>Kontur grob ziehen. Zum Scrollen neben den Plan tippen und wischen. Zum Einmessen die Wände wählen oder ihre W-Nummern antippen. Alle Maße in m.</p>'+
     items.map((o,i)=>{
       const refs=['X','Y'].map((k,j)=>{
         const pair=options.filter((p,n)=>axis(...ends(r,n))!==k.toLowerCase());
         const fixed=o.wall&&o.wall===o['ref'+k];
         const direction=j?'Senkrecht':'Waagrecht';
         return fixed?'<p><b>'+direction+'</b> · 0 m an W'+(r.points.findIndex(p=>p.id===o.wall)+1)+'</p>':
           select(i,'ref'+k,direction,[['','Wand wählen'],...pair])+field(i,'dist'+k,'Abstand zur Kante (m)');
       });
       const legacy='<p>Lage aus r5 · Abstände in m</p>'+(o.wall?field(i,'offset','Ab Startecke (m)'):
         '<div class="room-fields">'+field(i,'left','Von links')+field(i,'top','Von oben')+'</div>')+btn('convert',i,'Mit zwei Wänden einmessen');
       return panel(o,'obj-card',i)+field(i,'name','Name')+
         '<div class="room-fields">'+field(i,'length','Länge (m)')+field(i,'width','Breite (m)')+'</div>'+
         '<p>Länge '+((!('refX' in o)&&o.wall?axis(...ends(r,r.points.findIndex(p=>p.id===o.wall)))==='y':o.vertical)?'senkrecht':'waagrecht')+' · Breite ab 0</p>'+btn('rotate',i,'Um 90° drehen')+
         select(i,'wall','Lage',[['','Frei im Raum'],...options])+
         ('refX' in o?refs.join(''):legacy)+
         '<div class="room-math" role="status" id="objStatus'+i+'"></div>'+
         '<div class="room-row">'+btn('accept-object',i,'Objekt speichern','primary')+btn('cancel-object',i,'Entwurf verwerfen')+btn('remove-object',i,'Entfernen')+'</div></details>';
     }).join('');
 }
 function objectDrawing(r,s,pts){
   if(!r.objects?.length)return '';
   const shapes=[],names=[],guides=[],busy=[];
   const scale=s.valid?Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y)/s.lengths[0]:0;
   const pix=p=>({x:pts[0].x+p.x*scale,y:pts[0].y+p.y*scale});
   const line=(p,q,c,n,d='')=>'<path d="M'+pt(p)+'L'+pt(q)+'" fill="none" stroke="'+c+'" stroke-width="'+n+'" stroke-dasharray="'+d+'"/>';
   const text=(x,y,t,c,size=15)=>'<text x="'+x+'" y="'+(y+5)+'" text-anchor="middle" font-size="'+size+'" font-weight="700" paint-order="stroke" stroke="white" stroke-width="4" fill="'+c+'">'+esc(t)+'</text>';
   for(const [i,o] of r.objects.entries()){
     let m=s.objects.previews.get(i);
     const active=mode==='objects'&&activeObject===o.id&&!cleanPlan;
     const bad=s.objects.issues.has(i),color=bad?'#b23917':s.objects.overlap.has(i)?'#984920':'#60418c';
     const l=mm(o.length),w=mm(o.width,true);
     if(active&&s.valid){
       for(const id of [o.refX,o.refY]){
         const j=r.points.findIndex(p=>p.id===id);
         if(j>=0)guides.push(line(pts[j],pts[(j+1)%pts.length],'#5c3992',6));
       }
     }
     if(!l||w===null)continue;
     if(active&&scale&&!m&&'refX' in o){
       const centre={x:((o.hint?.x??400)-pts[0].x)/scale,y:((o.hint?.y??270)-pts[0].y)/scale};
       m=draftGuides(r,s,o,centre,l,w);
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
     shapes.push('<g data-object-id="'+i+'" data-cx="'+cx+'" data-cy="'+cy+'"><rect x="'+x+'" y="'+y+'" width="'+Math.max(.1,W)+'" height="'+Math.max(.1,H)+'" fill="'+color+'" fill-opacity=".19" stroke="'+color+'" stroke-width="'+(!W||!H?13:active?5:3)+'" stroke-dasharray="'+(bad?'10 4':'')+'"/>'+
       '<rect x="'+(cx-Math.max(W,30)/2)+'" y="'+(cy-Math.max(H,30)/2)+'" width="'+Math.max(W,30)+'" height="'+Math.max(H,30)+'" fill="transparent"/></g>');
     const name=(bad?'! ':'')+(o.name.trim()||'Objekt '+(i+1))+(off?' · schematisch':'');
     const tx=Math.min(798-Math.min(350,name.length*5),Math.max(Math.min(350,name.length*5)+2,cx));
     let ty=Math.max(20,Math.min(520,cy));
     for(let n=0;n<22&&busy.some(q=>Math.abs(tx-q.x)<(q.len+name.length)*4.8&&Math.abs(ty-q.y)<21);n++)ty=ty>508?22:ty+22;
     busy.push({x:tx,y:ty,len:name.length});
     if(Math.abs(ty-cy)>15)names.push(line({x:cx,y:cy},{x:tx,y:ty},color,1));
     names.push(text(tx,ty,name,color,Math.min(16,1120/name.length)));
     if(active&&!off)for(const q of m?.lines||[]){
       const a=pix(q.start),z=pix(q.end),horizontal=q.key==='x',known=q.d!==null;
       const c=known?'#16496c':'#694394',dx=horizontal?0:7,dy=horizontal?7:0;
       const length=Math.hypot(z.x-a.x,z.y-a.y);
       let mark=line(a,z,c,2.7,known?'':'7 4');
       for(const v of [a,z])mark+=line({x:v.x-dx,y:v.y-dy},{x:v.x+dx,y:v.y+dy},c,3);
       if(length>13){
         const angle=Math.atan2(z.y-a.y,z.x-a.x)*180/Math.PI;
         mark+='<path transform="translate('+pt(z)+') rotate('+angle+')" d="M0 0L-11 -5V5Z" fill="'+c+'"/>';
       }else if(!length){
         mark+='<circle cx="'+z.x+'" cy="'+z.y+'" r="5" stroke="'+c+'" stroke-width="3" fill="white"/>';
       }
       const label='W'+(q.j+1)+(known&&showMeasures?' · '+meters(q.d)+' m':'');
       const pad=label.length*4+10;
       const sign=s.dir[q.j][1]*(horizontal?-1:1)*(s.clockwise?1:-1);
       const tx=horizontal?a.x+sign*Math.max(length/2,pad):a.x+(a.x>685?-1:1)*pad;
       const ty=horizontal?a.y-17:a.y+sign*Math.max(length/2,18);
       mark+=text(Math.max(66,Math.min(734,tx)),ty,label,c,15);
       guides.push('<g data-guide="'+q.key+'" data-measured="'+known+'">'+mark+'</g>');
     }
   }
   return shapes.join('')+'<g pointer-events="none">'+guides.join('')+names.join('')+'</g>';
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
   const items=r.objects??=[];
   if(action==='add-object'){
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
   const r=current(),o=r?.objects?.[Number(el.dataset.index)];
   if(!o)return;
   if(k==='wall'&&(o.offset||o.left||o.top||o.distX||o.distY)&&!confirm('Lage wechseln und betroffene Abstände neu einmessen?')){el.value=o.wall;return;}
   remember(r,el.tagName==='INPUT'?el:null);editObject(o);
   if(k==='wall'||k.startsWith('ref')){
     convert(r,o);
     if(k==='wall'){
       if(o.wall&&o.wall!==el.value)o[o.refX===o.wall?'distX':'distY']='';
       bindWall(r,o,el.value);
     }else{o[k]=el.value;o['dist'+k.at(-1)]='';}
     dirty();refresh();return;
   }
   o[k]=el.value;dirty();update();
 }
 function pointer(e){
   const svg=$('floorBoard');
   if(!svg||S.view!=='rooms'||S.busy||mode!=='objects'||cleanPlan||!e.isPrimary)return;
   const r=current(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   if(e.type==='pointerdown'){
     const node=e.target.closest('[data-object-id]');if(!node||e.button!==0)return;
     drag={node,p,id:e.pointerId,i:Number(node.dataset.objectId)};
     svg.setPointerCapture(e.pointerId);return;
   }
   if(!drag||drag.id!==e.pointerId)return;
   const {node,i}=drag,dx=p.x-drag.p.x,dy=p.y-drag.p.y;
   if(e.type==='pointermove'){
     if(Math.hypot(dx,dy)>4)drag.moved=true;
     if(drag.moved){
       node.setAttribute('transform','translate('+dx+' '+dy+')');
       for(const guide of svg.querySelectorAll('[data-guide]'))guide.setAttribute('visibility','hidden');
     }
     return;
   }
   const moved=drag.moved||Math.hypot(dx,dy)>4;drag=null;
   if(e.type==='pointercancel'){update();return;}
   ignoreClick=performance.now()+350;
   const o=r.objects[i];if(!o)return;
   if(moved){
     if((o.distX||o.distY||o.offset||o.left||o.top)&&!confirm('Grob verschieben und Abstände neu einmessen? Die Wandbindung bleibt erhalten.')){update();return;}
     remember(r);editObject(o);convert(r,o);
     o.hint={x:Math.max(0,Math.min(800,+node.dataset.cx+dx)),y:Math.max(0,Math.min(540,+node.dataset.cy+dy))};
     o.distX=o.distY='';bindWall(r,o,o.wall);dirty();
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
   if(mode==='objects')return cleanPlan?'<p>Objekteingaben sind zusammen mit den Beschriftungen ausgeblendet.</p><button data-room-action="labels">Objekte bearbeiten</button>':objectEditor(r);
   if(!r.closed&&!r.points.some(p=>p.length))return '<h2>Skizze zeichnen</h2><p>Ecken der Reihe nach setzen. Zum Ändern eine Ecke wählen. Nach „Form schließen“ beginnt die Bemaßung.</p>';
   if(mode==='doors'){
     const items=walls(r).map((p,i)=>[p.id,label(r,i)]);
     return '<h2>Türen</h2><p>Auf die Wand tippen oder Wand wählen. Abstand ab der ersten genannten Ecke bis zur näheren Türkante.</p>'+
       '<select id="doorWall" aria-label="Wand für neue Tür">'+choices(items,r.points[chosenWall]?.id)+'</select>'+
       '<button id="addDoor" data-room-action="door-add">+ Tür an dieser Wand</button><p>Links und rechts aus dem Raum gesehen, mit Blick zur Wand. Der Punkt markiert den Anschlag.</p>'+
       r.doors.map((d,i)=>panel(d,'door',i)+'<div class="room-row"><strong>Tür '+(i+1)+'</strong><button data-room-action="door-remove" data-index="'+i+'">Entfernen</button></div>'+
         '<select aria-label="Tür '+(i+1)+' · Wand" data-door-key="wall" data-index="'+i+'">'+choices(items,d.wall)+'</select>'+
         ['width','offset'].map(k=>d[k]&&doorMM(d,k)===null?'<p class="floor-msg">Ungültige Altangabe '+(k==='width'?'Breite':'Abstand')+' in m · '+esc(d[k])+'</p>':'').join('')+
         '<div class="room-fields"><label>Breite (cm)'+fieldFor('width',cmValue(d,'width'),i,'Türbreite '+(i+1)+' in cm')+'</label><label>Abstand (cm)'+fieldFor('offset',cmValue(d,'offset'),i,'Türabstand '+(i+1)+' in cm')+'</label>'+
         '<label>Anschlag<select data-door-key="hinge" data-index="'+i+'">'+choices([['left','Links'],['right','Rechts']],d.hinge)+'</select></label>'+
         '<label>Öffnung<select data-door-key="swing" data-index="'+i+'">'+choices([['in','Nach innen'],['out','Nach außen']],d.swing)+'</select></label></div>'+
         '<div class="floor-msg" id="doorError'+i+'">'+esc(s.doorErrors.get(d.id)||'')+'</div></details>').join('');
   }
   return '<h2>Wandmaße</h2><p>Jede Wand in Metern messen. Dezimalkomma oder Punkt, maximal drei Nachkommastellen.</p>'+
     (r.points.length?'<div id="wallLocator"></div><div class="room-wall-list">'+walls(r).map((p,i)=>panel(p,'wall',i)+
       '<div class="room-row"><label>Messmaß (m)'+fieldFor('length',p.length,i,label(r,i)+' in Metern')+'</label>'+
       '<button data-room-action="correct" data-index="'+i+'">Korrektur prüfen</button></div>'+
       (p.corrected?'<p>Übernommen · '+esc(p.corrected)+' m statt '+esc(p.length)+' m</p><button data-room-action="revert" data-index="'+i+'">Messmaß verwenden</button>':'')+'</details>').join('')+'</div>':'')+
     '<p>Die Skizze gibt die Richtung vor. Sobald alle Maße passen, erscheint der maßstäbliche Plan.</p>';
 }
 function view(){
   const r=current(),rooms=S.order.rooms||[];
   if(selectedId!==r?.id)select(r);
   const header='<div class="room-row room-title"><div><h1>Bodenbelag · Raummaß</h1><div class="muted">Nur Maße · keine Bodenpreise oder Materialbestellung</div></div>'+
     '<button data-room-action="add">+ Raum</button></div>';
   if(!r)return header+(S.orderDirty?'<button data-room-action="save">Änderungen speichern</button>':'')+'<div class="panel panelbody"><h2>Ersten Raum anlegen</h2><p>Raum benennen, Ecken einzeichnen, dann Wandlängen und Türen eintragen.</p><button class="primary" data-room-action="add">Raum anlegen</button></div>';
   const s=solve(r),btn=(key,txt,disable=false)=>'<button data-room-action="'+key+'" '+(disable?'disabled':'')+'>'+txt+'</button>';
   return header+'<div class="room-row room-picker"><label>Raum wählen<select id="roomSelect">'+choices(rooms.map((q,i)=>[q.id,(i+1)+' · '+(q.name||'Ohne Namen')]),r.id)+'</select></label>'+
     '<label>Raumname<input id="roomName" value="'+esc(r.name)+'"></label>'+btn('photos','Raumfotos')+btn('remove','Raum löschen')+
     '<button class="primary" data-room-action="save">Speichern</button></div>'+
     '<div class="room-layout'+(listHidden?' no-list':'')+'"><section class="panel room-work"><div class="room-row room-tools">'+
     (!r.closed?btn('close','Form schließen',r.points.length<3)+btn('undo','Rückgängig',!steps.length):btn('reopen','Skizze korrigieren')+(mode==='objects'?btn('undo','Rückgängig',!steps.length):''))+
     '<button data-room-action="measures" '+(cleanPlan?'disabled':'')+' aria-pressed="'+(showMeasures&&!cleanPlan)+'">Maße anzeigen '+(showMeasures&&!cleanPlan?'✓':'')+'</button>'+
     btn('labels',cleanPlan?'Beschriftungen einblenden':'Alle Beschriftungen ausblenden')+
     (['draw','walls','move'].includes(mode)?btn('list',listHidden?'Wandmaßliste einblenden':'Wandmaßliste ausblenden'):'')+
     (!r.closed?'<select id="cornerSelect" '+(!showMeasures||cleanPlan?'disabled':'')+' aria-label="Ecke wählen">'+choices([['-1','Ecke wählen'],...r.points.map((p,i)=>[String(i),'Ecke '+(i+1)])],String(corner))+'</select>'+
     btn('move',mode==='move'?'Abbrechen':'Versetzen',cleanPlan||!showMeasures||corner<0)+btn('delete','Ecke löschen',cleanPlan||!showMeasures||corner<0):'')+'</div>'+ 
     '<div id="sketchNote" role="status"></div>'+
     '<svg id="floorBoard" viewBox="0 0 800 540" role="group" aria-label="Raumgrundriss, Ecken und Wände antippen"></svg>'+
     '<div id="floorRefs"></div><div id="objectKey"></div><div class="room-row floor-caption"><strong id="floorScale"></strong><span id="floorSaved"></span></div>'+
     '<div id="floorResult" aria-live="polite"></div></section>'+
     '<aside '+(listHidden?'hidden':'')+' class="panel room-work"><div class="room-tabs">'+
     '<button data-room-action="walls" aria-pressed="'+(mode!=='doors'&&mode!=='objects')+'">Wände</button>'+
     '<button data-room-action="doors" aria-pressed="'+(mode==='doors')+'" '+(!r.closed?'disabled':'')+'>Türen ('+r.doors.length+')</button>'+
     '<button data-room-action="objects" aria-pressed="'+(mode==='objects')+'" '+(!r.closed?'disabled':'')+'>Objekte ('+(r.objects?.length||0)+')</button></div>'+
     '<div id="roomEditor">'+editor(r,s)+'</div></aside></div>'+
     '<p class="room-math">Genauigkeit 1 mm. Die Fläche wird aus dem gemessenen geschlossenen Vieleck berechnet, ohne Zwischenrundung. Anzeige bis 0,000001 m² und 0,001 m. Keine Übergangsprofile.</p>';
 }
 function update(){
   const r=current();if(!r||!$('floorBoard'))return;
   const s=solve(r);
   $('floorRefs').replaceChildren();
   $('floorBoard').classList.toggle('object-mode',mode==='objects'&&!cleanPlan);
   $('floorBoard').innerHTML=canvas(r,s);
   const undo=document.querySelector('[data-room-action="undo"]');
   if(undo)undo.disabled=!steps.length;
   $('objectKey').textContent=cleanPlan?'':(r.objects||[]).map((o,i)=>'O'+(i+1)+' · '+(o.name.trim()||'Ohne Namen')).join('  /  ');
   for(const [i,o] of (r.objects||[]).entries()){
     const el=$('objStatus'+i);if(!el)continue;
     const msg=s.objects.issues.get(i);
     const card=el.closest('details');
     card.querySelector('summary').textContent=(o.name.trim()||'Objekt '+(i+1))+(msg?' · ! prüfen':'')+(o.draft?' · Entwurf':'')+(s.objects.overlap.has(i)?' · Überlappung':'');
     card.classList.toggle('room-invalid',!!msg);
     card.querySelector('[data-room-action="accept-object"]').disabled=!!msg;
     card.querySelector('[data-room-action="cancel-object"]').hidden=!o.draft;
     card.classList.toggle('obj-active',activeObject===o.id);
     el.classList.toggle('floor-msg',!!msg||s.objects.overlap.has(i));
     el.textContent=msg||('Fläche '+square(BigInt(mm(o.length))*BigInt(mm(o.width,true)))+(s.objects.overlap.has(i)?' · Überlappung':''));
   }
   if($('doorWall'))$('doorWall').value=r.points[chosenWall]?.id||'';
   const locator=$('wallLocator');
   if(locator&&walls(r).length){
     const pts=geometry(r,s),i=Math.min(chosenWall,walls(r).length-1);
     locator.innerHTML='<svg viewBox="0 0 800 540" aria-hidden="true"><polyline points="'+pts.map(pt).join(' ')+(r.closed?' '+pt(pts[0]):'')+'" stroke="#476676" stroke-width="10" fill="none"/><path d="M'+pt(pts[i])+'L'+pt(pts[(i+1)%pts.length])+'" stroke="#0067aa" stroke-width="32" stroke-linecap="round"/></svg><strong>'+esc(wallInfo(r,s,i))+'</strong>';
   }
   $('floorScale').textContent=s.valid&&mode!=='move'?'Maßstäblicher Plan':'Skizze · ohne Maßstab';
   $('floorSaved').textContent=S.orderDirty?'Ungespeicherte Eingaben':'Gespeichert';
   $('floorResult').innerHTML=result(r,s);
   $('sketchNote').className=notice?'floor-msg':'';
   $('sketchNote').textContent=notice||(cleanPlan?'Planansicht · Zum Bearbeiten im Plan Beschriftungen einblenden.':
     mode==='objects'?'Ziehen = grobe Lage. W-Nummern wählen und Abstände zur nahen Objektkante eingeben.':
     mode==='move'?'Neue Lage der gewählten Ecke antippen. Nachbarwände bleiben rechtwinklig.':
     mode==='doors'?'Für eine neue Tür an die Wand tippen. Orange markiert eine noch ungeprüfte Lage.':
     !r.closed&&!showMeasures?'Zum Zeichnen „Maße anzeigen“ einschalten.':
     !r.closed?(r.points.length<2?'Ecken der Reihe nach antippen. Wände rasten waagrecht oder senkrecht ein.':
       'Nächste Wand '+(axis(r.points.at(-2),r.points.at(-1))==='x'?'senkrecht':'waagrecht')+(showMeasures?' · Zum Schließen auf Ecke 1 tippen.':' · „Form schließen“ wählen.')):
     'W'+(chosenWall+1)+' ausgewählt · ✓ erfasst · ? fehlt · ! ungültig · K korrigiert');
   document.querySelectorAll('[data-room-input="length"]').forEach(el=>{
     const i=Number(el.dataset.index);el.setAttribute('aria-invalid',String(r.closed&&s.bad.has(i)));
     const panel=el.closest('details');
     panel.classList.toggle('room-invalid',s.bad.has(i));
     panel.classList.toggle('wall-active',chosenWall===i);
     panel.querySelector('summary').textContent=wallInfo(r,s,i);
     el.readOnly=!!r.points[i].corrected;
     panel.querySelector('[data-room-action="correct"]').disabled=!r.closed||s.perimeter===null||!s[s.dir[i][0]];
   });
   r.doors.forEach((d,i)=>{if($('doorError'+i)){
     $('doorError'+i).textContent=s.doorErrors.get(d.id)||'';
     const j=r.points.findIndex(p=>p.id===d.wall);
     $('doorError'+i).closest('details').classList.toggle('room-invalid',s.doorErrors.has(d.id));
     $('doorError'+i).closest('details').querySelector('summary').textContent='Tür '+(i+1)+' · W'+(j+1)+(s.doorErrors.has(d.id)?' · ! prüfen':' · '+cmValue(d,'width')+' cm');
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
   listHidden=false;expanded.add(r.points[i].id);chosenWall=i;corner=-1;mode='walls';notice='';refresh();
   const field=document.querySelector('[data-room-input="length"][data-index="'+i+'"]');
   field?.focus();field?.select();
 }
 function addDoor(r,i,hint=.5){
   if(!r.closed||!r.points[i])return;
   chosenWall=i;corner=-1;
   r.doors.push({id:uuid(),wall:r.points[i].id,offsetCm:'',widthCm:'',hint,hinge:'left',swing:'in'});
   expanded.add(r.doors.at(-1).id);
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
   if(cleanPlan||mode==='objects'&&performance.now()<ignoreClick)return;
   const svg=$('floorBoard'),pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   const x=Math.max(22,Math.min(778,Math.round(pos.x))),y=Math.max(22,Math.min(518,Math.round(pos.y)));
   const c=e.target.closest('[data-corner]'),w=e.target.closest('[data-wall]'),d=e.target.closest('[data-door]');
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
   if(d&&mode==='doors'){expanded.add(r.doors[Number(d.dataset.door)].id);refresh();document.querySelectorAll('[data-room-input="width"]').item(Number(d.dataset.door))?.focus();return;}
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
     if(o.wall&&axis(...ends(r,r.points.findIndex(p=>p.id===o.wall)))===axis(...ends(r,best.i))){
       notice='Für einen Wechsel der gebundenen Wand die Lage im Objekt ändern.';update();return;
     }
     if(o['ref'+k]===id){notice='';update();return;}
     remember(r);editObject(o);convert(r,o);o['ref'+k]=id;o['dist'+k]='';dirty();refresh();return;
   }
   if(!w&&best.dist>35){notice='Bitte eine Wand oder Ecke antippen.';update();return;}
   if(mode==='doors')addDoor(r,best.i,best.u);else pickWall(r,best.i);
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
   const info='W'+(i+1)+' · Messmaß '+p.length+' m'+(p.corrected?' · bisher '+p.corrected+' m':'')+
     '\nVorschlag '+meters(q.n)+' m · Änderung zum verwendeten Maß '+(q.delta>0?'+':'−')+meters(Math.abs(q.delta))+' m';
   if(q.reason){alert(info+'\n'+q.reason+' Keine Übernahme.');return;}
   if(confirm(info+(q.checkObjects?'\nObjektmaße oder Lage müssen danach noch geprüft werden.':'')+'\nDer Grundriss schließt mit diesem Wert. Das ist keine Aussage über die Messursache. Korrektur übernehmen?')){
     p.corrected=q.value;dirty();refresh();
   }
 }
 function bind(){
   for(const key of ['pointerdown','pointermove','pointerup','pointercancel'])document.addEventListener(key,pointer);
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
        if(summary.dataset.select==='obj-card'){activeObject=panel.open?'':id;update();}
        if(summary.dataset.select==='wall'){chosenWall=Number(summary.dataset.index);update();}
        return;
      }
      if(!btn||btn.disabled)return;
     const action=btn.dataset.roomAction,i=Number(btn.dataset.index);
     if(action==='add'){
       const list=S.order.rooms??=[],room=fresh('Raum '+(list.length+1));
       list.push(room);showMeasures=true;select(room);dirty();refresh();$('roomName').select();return;
     }
     if(action==='save')return run(async()=>{await persist(false);refresh();toast('Raumaufmaß gespeichert.');});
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
       case 'labels':cleanPlan=!cleanPlan;notice='';if(mode==='move')mode=r.closed?'walls':'draw';break;
       case 'list':listHidden=!listHidden;break;
       case 'measures':showMeasures=!showMeasures;corner=-1;if(mode==='move')mode=r.closed?'walls':'draw';notice='';break;
       case 'move':if(r.closed)return;mode=mode==='move'?(r.closed?'walls':'draw'):'move';notice='';break;
       case 'correct':return correct(r,i);
       case 'revert':if(!confirm('Das ursprüngliche Messmaß wieder verwenden?'))return;
         delete r.points[i].corrected;chosenWall=i;dirty();break;
       case 'wall':return pickWall(r,i);
       case 'add-object':case 'remove-object':case 'rotate':case 'convert':case 'accept-object':case 'cancel-object':
         return objectClick(r,i,action);
       case 'objects':case 'doors':case 'walls':expanded.clear();activeObject='';mode=action;corner=-1;notice='';break;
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
     else if(key==='width'||key==='offset'){r.doors[i][key+'Cm']=el.value;delete r.doors[i][key];}
     else return;
     dirty();update();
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
     if(el.id==='doorWall'){chosenWall=r.points.findIndex(p=>p.id===el.value);update();}
     if(key){
       const door=r.doors[Number(el.dataset.index)];
       if(key==='wall'){
         if(!confirm('Tür an die gewählte Wand verschieben? Den Abstand ab der neuen Startecke bitte prüfen.')){el.value=door.wall;return;}
         door.hint=.5;
       }
       door[key]=el.value;chosenWall=r.points.findIndex(p=>p.id===door.wall);dirty();update();
     }
   });
 }
 if(typeof document!=='undefined')bind();
 return {hasFloor,onlyFloor,validate,shapeError,solve,suggestion,doorMM,attach,close,view,update,select,geometry,forgetSteps};
})();
