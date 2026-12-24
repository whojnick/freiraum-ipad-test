'use strict';
// A4 in points, top-left origin. The two standard PDF fonts cover WinAnsi.
// For other alphabets only the affected text run is imaged with local fonts.
const Workshop=(()=>{
 const height=841.89, left=42, right=553, width=511;
 const num=n=>String(+n.toFixed(5));
 const cm=n=>fmt(n,6)+' cm', dims=(a,b)=>fmt(a,6)+' × '+fmt(b,6);
 const title=p=>p.label?.trim()||p.work;
 const winExtra='€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';
 const plain=s=>String(s??'').replace(/\s+/gu,' ').trim();
 function encoded(text){
   let hex='';
   for(const char of text){
     let n=char.codePointAt(0);
     if(n<32||n>255||n>=127&&n<160){
       const index=winExtra.indexOf(char);
       if(index<0||n===0)return null;
       n=index+128;
     }
     hex+=n.toString(16).padStart(2,'0');
   }
   return '<'+hex+'>';
 }
 function booklet(order,kind){
  let page;
  const pages=[],ctx=document.createElement('canvas').getContext('2d');
  const font=(size,bold)=> (bold?'bold ':'')+size+'px Arial, sans-serif';
  function measure(t,size,bold=false){
    ctx.font=font(100,bold);
    return ctx.measureText(t).width*size/100;
  }
  function wrap(text,limit,size,bold=false){
    const lines=[];let s='';
    for(const word of plain(text).split(' ')){
      if(s&&measure(s+' '+word,size,bold)>limit){lines.push(s);s='';}
      if(s)s+=' ';
      for(const ch of word){
        if(s&&measure(s+ch,size,bold)>limit){lines.push(s);s='';}
        s+=ch;
      }
    }
    return [...lines,s];
  }
  function short(t,limit,size,bold=false){
    const chars=Array.from(plain(t));
    if(measure(chars.join(''),size,bold)<=limit)return chars.join('');
    let i=0;while(i<chars.length&&measure(chars.slice(0,i+1).join('')+'…',size,bold)<=limit)i++;
    return chars.slice(0,i).join('')+'…';
  }
  function cmd(s){page.commands.push(s);}
  function text(x,y,t,size=10,bold=false,align='left',limit=510,gray=.1,vertical=false){
    t=plain(t);
    if(!t)return;
    const natural=measure(t,size,bold);
    const w=Math.min(natural,limit),offset=align==='right'?w:align==='center'?w/2:0;
    if(vertical)y+=offset;else x-=offset;
    const matrix=(vertical?'0 1 -1 0 ':'1 0 0 1 ')+num(x)+' '+num(height-y);
    const hex=encoded(t);
    if(hex){
      cmd('BT '+gray+' g /'+(bold?'B':'R')+' '+size+' Tf '+num(100*w/natural)+' Tz '+matrix+' Tm '+hex+' Tj ET');
    }else{
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil((w+2)*4);canvas.height=Math.ceil(size*6);
      const c=canvas.getContext('2d');
      c.scale(4,4);c.font=font(size,bold);c.fillText(t,1,size,w);
      const a=c.getImageData(0,0,canvas.width,canvas.height).data;
      const mask=new Uint8Array(a.length/4);
      for(let i=0;i<mask.length;i++)mask[i]=a[i*4+3];
      const id=page.glyphs.push({mask,w:canvas.width,h:canvas.height});
      cmd('q '+matrix+' cm '+num(canvas.width/4)+' 0 0 '+num(canvas.height/4)+' -1 '+num(size-canvas.height/4)+' cm /T'+id+' Do Q');
    }
  }
  function line(x,y,u,v,gray=.32,weight=.65,dash=''){
    cmd(gray+' G '+num(weight)+' w ['+dash+'] 0 d '+num(x)+' '+num(height-y)+' m '+num(u)+' '+num(height-v)+' l S');
  }
  function rect(x,y,w,h,fill=null,edge=.25,dash='',weight=.75){
    const op=fill===null?'S':edge===null?'f':'B';
    cmd((fill??1)+' g '+(edge??0)+' G '+num(weight)+' w ['+dash+'] 0 d '+[x,height-y-h,w,h].map(num).join(' ')+' re '+op);
  }
  function arrow(x,y,length,rotated){
    const a=length/2,b=length*.23;
    const point=(u,v)=>[num(x+(rotated?u:v)),num(height-y-(rotated?v:u))].join(' ');
    const start=point(-a,0),end=point(a-b,0);
    cmd('0.15 G 0.15 g [] 0 d '+num(Math.min(1.35,length/14))+' w '+start+' m '+end+' l S '+
      point(a,0)+' m '+point(a-b*1.4,b*.7)+' l '+point(a-b*1.4,-b*.7)+' l h f');
  }
  function dim(x,y,len,label,vertical=false,below=false){
    if(vertical){
      line(x,y,x,y+len);for(const j of [y,y+len])line(x-3,j,x+3,j);
      text(x-6,y+len/2,label,9.5,true,'center',270,.15,true);
    }else{
      line(x,y,x+len,y);for(const j of [x,x+len])line(j,y-3,j,y+3);
      text(x+len/2,y+(below?13:-6),label,9.5,true,'center',270);
    }
  }
  function start(sub,tag,stock=''){
    page={commands:[],glyphs:[]};pages.push(page);
    if(kind==='Stoffzuschnitt'){text(right,815,String(pages.length),9,true,'right');return;}
    text(left,48,'FREIRAUM',17,true);text(left,60,'Camping & Raumausstattung',8.5,false,'left',200,.34);
    text(right,60,'WERKSTATT  ·  ZUSCHNITTPLAN',9,true,'right',230,.32);line(left,70,right,70,.25,1.3);
    text(left,102,kind,18,true);
    if(sub)text(left+measure(kind,18,true)+7,102,'· '+sub,18,false,'left',310,.36);
    const customer=kind==='Plattenzuschnitt'?[order.customer.company,order.customer.last_name].filter(Boolean).join(' · '):'';
    const fields=[[customer||kind==='Plattenzuschnitt'?'Kommission':'Kunde',customer||order.customer.name,42,184],
      ['Angebot / Projekt',(order.quote_no||'ohne Nr.')+' · '+order.title,236,205],
      [tag[0],tag[1],452,101]];
    let end=143;
    for(const [key,v,x,w] of fields){
      text(x,122,key.toLocaleUpperCase('de'),8,false,'left',w,.32);
      const lines=wrap(v,w-3,10,true);
      lines.slice(0,2).forEach((s,i)=>text(x,136+i*12,lines.length>2&&i===1?short(lines.slice(1).join(' '),w-3,10,true):s,10,true,'left',w));
      if(lines.length>1)end=155;
    }
    line(left,end+4,right,end+4,.72);
    if(stock)text(left,end+19,stock,10,true,'left',width);
    line(left,792,right,792,.68);
    text(left,808,'FREIRAUM  /  '+kind+'  ·  Stand '+order.revision,8.5,false,'left',390,.33);
    text(right,808,'Seite '+pages.length,8.5,false,'right',100,.33);
    return end+4;
  }
  async function done(){
    const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>',null];
    for(const font of ['Helvetica','Helvetica-Bold'])objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /'+font+' /Encoding /WinAnsiEncoding >>');
    const refs=[];
    async function stream(raw,attr=''){
      const flate=await deflated(raw),body=flate||raw;
      return objects.push({spec:'<< '+attr+(flate?' /Filter /FlateDecode':'')+' /Length '+body.length+' >>',body})-1;
    }
    for(const p of pages){
      const resources=[];
      for(const [i,g] of p.glyphs.entries()){
        const im='/Type /XObject /Subtype /Image /ColorSpace /DeviceGray /BitsPerComponent 8 /Width '+g.w+' /Height '+g.h;
        const mask=await stream(g.mask,im),ref=await stream(new Uint8Array(g.mask.length),im+' /SMask '+mask+' 0 R');
        resources.push('/T'+(i+1)+' '+ref+' 0 R');
      }
      const ref=await stream(bytes(p.commands.join('\n')));
      refs.push(objects.length+' 0 R');
      objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.276 841.89] /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << '+resources.join(' ')+' >> >> /Contents '+ref+' 0 R >>');
    }
    objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+refs.join(' ')+'] >>';
    const parts=[],offsets=[];let n=0;
    const write=v=>{const b=typeof v==='string'?bytes(v):v;parts.push(b);n+=b.length;};
    write('%PDF-1.4\n%äöü\n');
    for(let i=1;i<objects.length;i++){
      const v=objects[i];offsets.push(String(n).padStart(10,'0')+' 00000 n \n');
      write(i+' 0 obj\n');
      if(typeof v==='string')write(v);
      else{write(v.spec+'\nstream\n');write(v.body);write('\nendstream');}
      write('\nendobj\n');
    }
    const xref=n;
    write('xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return concat(parts);
  }
  return {measure,wrap,short,text,line,rect,arrow,dim,start,done};
 }

 // Table rows may wrap across lines and pages. Never repeat the drawing
 // or add the quantity a second time on a continuation.
 function table(doc,y,heading,heads,xs,rows,next,rowGap=10){
   const {text,line,wrap}=doc;
   const sizes=xs.map((x,i)=>(xs[i+1]??right)-x-7);
   function header(){
     text(left,y,heading,12,true);y+=21;
     heads.forEach((v,i)=>text(xs[i]+2,y,v,8.5,true,'left',sizes[i],.32));
     line(left,y+6,right,y+6,.55);y+=21;
   }
   if(y+52>776)y=next();
   header();
   for(const row of rows){
     const cols=row.map((v,i)=>wrap(v,sizes[i],9,i===0));
     const lines=Math.max(...cols.map(c=>c.length));
     if(y+(Math.min(lines,30)-1)*11>773){y=next();header();}
     for(let j=0;j<lines;j++){
       if(y>773){y=next();header();}
       cols.forEach((col,i)=>{if(col[j])text(xs[i]+2,y,col[j],9,i===0,'left',sizes[i]);});
       y+=11;
     }
     line(left,y-4,right,y-4,.81,.5);y+=rowGap;
   }
   return y;
 }
 function plates(o){
   const doc=booklet(o,'Plattenzuschnitt'),{text,line,rect,dim,measure,short,start}=doc;
   // A drawing represents one physical size. Keep every source position in the list.
   const map=new Map();
   for(const p of o.items.filter(p=>p.plate_mode==='new')){
     const key=JSON.stringify([p.length,p.width,p.plate_thickness].map(Freiraum.n));
     if(!map.has(key))map.set(key,{p,count:0,items:[]});
     const g=map.get(key);g.items.push(p);g.count+=Freiraum.n(p.quantity);
   }
   const groups=[...map.values()];
   const fit=p=>Math.min(396/p.length,154/p.width);
   const common=Math.min(...groups.map(g=>fit(g.p)));
   for(let i=0;i<groups.length;i+=2){
     const pair=groups.slice(i,i+2),tag=['Maßgruppen',(i+1)+(pair.length===2?'–'+(i+2):'')+' von '+groups.length];
     const more=()=>{start('Positionen · Fortsetzung',tag);return 194;};
     const xs=[42,89,298,354,475];
     const rows=pair.flatMap(g=>g.items.map(p=>[p.seq,title(p),p.quantity,dims(p.length,p.width)+' cm',cm(p.plate_thickness)]));
     // Reserve space for wrapped names before scaling. Keep the original spacing
     // for short lists and let the table paginate when two drawings need the room.
     const lines=rows.reduce((sum,row)=>sum+Math.max(...row.map((v,k)=>
       doc.wrap(v,(xs[k+1]??right)-xs[k]-7,9,k===0).length)),0);
     const rowGap=11*lines+10*rows.length>138?5:10;
     const tableY=Math.max(pair.length===2?480:400,Math.min(611,742-11*lines-rowGap*rows.length));
     const step=Math.min(211,(tableY-189)/pair.length);
     const maxHeight=step-57;
     const pageScale=Math.min(common,...pair.map(g=>maxHeight/g.p.width));
     start('',tag);
     pair.forEach(({p,count,items},j)=>{
       const center=175.5+(j+.5)*step,cx=303;
       const scale=pageScale*p.width<65||pageScale*p.length<105?Math.min(maxHeight/p.width,fit(p)):pageScale;
       const compactThin=scale*p.width<49&&step<202;
       const cy=center-(compactThin?24:0);
       const w=scale*p.length,h=scale*p.width,x=cx-w/2,y=cy-h/2;
       const thick='Stärke '+cm(p.plate_thickness);
       rect(x,y,w,h,.9,.21,'',1);
       dim(x,y-14,w,cm(p.length));dim(x-15,y,h,cm(p.width),true);
       const vertical=w<82&&h>99&&w>=48;
       const inside=(w>=82&&h>=49)||vertical;
       let tx=cx,ty=cy,span=(vertical?h:w)-10;
       // An extremely thin board cannot carry three readable lines inside.
       if(!inside){
         if(h<49){ty=cy+(compactThin?55:62);line(cx,cy+h/2,cx,ty-30);}
         else{tx=443;line(cx+w/2,cy,tx-94,cy);}
         span=h<49?390:170;
       }
       const gap=inside?Math.min(21,(vertical?w:h)*.275):18;
       const caption=items.every(item=>title(item)===title(p))?title(p):items.length+' Positionen';
       const captions=[count+' ×',caption,thick];
       captions.forEach((value,k)=>{
         const size=Math.max(9,Math.min([15,12.5,12][k],gap*.78));
         const label=k===1?short(value,span,size):value;
         text(tx+(vertical?(k-1)*gap:0),ty+(vertical?0:(k-1)*gap)+size*.32,label,size,k!==1,'center',span,.1,vertical);
       });
       const rule=center+step/2-11.5;
       line(left,rule,right,rule,.78,.5);
     });
     table(doc,tableY,'Positionen',['Pos.','Bezeichnung','Anzahl','Platte L × B','Stärke'],xs,rows,more,rowGap);
   }
   return doc.done();
 }
 const round=Freiraum.rounded;
 // Sweep between horizontal edges. A gap continues only with the very same
 // endpoints, so a shorter piece can never create an imaginary full strip.
 function gaps(pieces,w,h){
   const ys=[...new Set([0,h,...pieces.flatMap(p=>[round(p.y),round(p.y+p.length)])])].sort((a,b)=>a-b);
   const result=[];let previous=new Map();
   for(let i=1;i<ys.length;i++){
     const y=ys[i-1],bottom=ys[i],active=pieces.filter(p=>round(p.y)<bottom&&round(p.y+p.length)>y).sort((a,b)=>a.x-b.x);
     const next=new Map();let x=0;
     function gap(end){
       if(end<=x)return;
       const key=x+'|'+end;
       let r=previous.get(key);
       if(!r){r={x,y,width:round(end-x),length:0};result.push(r);}
       r.length=round(bottom-r.y);next.set(key,r);
     }
     for(const p of active){gap(round(p.x));x=round(p.x+p.width);}
     gap(w);previous=next;
   }
   return result;
 }
 function sections(plan,w){
   const parts=[];
   for(const row of plan.rows){
     const key=JSON.stringify([row.height,row.pieces.map(p=>[p.position.id,p.x,p.y,p.width,p.length,p.rotated,p.role,!!p.strip])]);
     if(parts.at(-1)?.key===key)parts.at(-1).count++;
     else parts.push({key,row,count:1,free:gaps(row.pieces,w,row.height)});
   }
   return parts;
 }
 function boxRows(p){
   const data=[['Platte L × B',dims(p.length,p.width)+' cm'],['Schaumstärke',cm(p.foam_height)],
     ['Plattenstärke',cm(p.plate_thickness)],['Zugabe',cm(p.allowance)]];
   const m=Freiraum.size(p);
   for(const [k,v] of [['Kett',p.fabric.rapport_kett],['Schuss',p.fabric.rapport_schuss],
        ['Polsternase L',round(m.length-p.length)],['Polsternase B',round(m.width-p.width)]]){
     if(v>0)data.push([k,cm(v)]);
   }
   if(p.backrest)data.push([p.r1?'Formschaum O / U':'Formlehne O / U',p.top_cm+' / '+p.bottom_cm+' cm']);
   if(p.r1){
     data.unshift(['Ausführung',executionLabel(p)]);
     if(!Freiraum.hasPlate(p))data.find(x=>x[0]==='Platte L × B')[0]='Maß L × B';
     return data.filter(([key])=>!(key==='Plattenstärke'&&!Freiraum.hasPlate(p)||key==='Schaumstärke'&&p.execution==='K'||key==='Zugabe'&&Freiraum.freeEdge(p)));
   }
   return data;
 }
 // Equal scale within a run. Boundaries only select a viewport in the original coordinates.
 function windows(length,breadth){
   const limit=Math.max(140,Math.min(245,breadth*1.65));
   const count=Math.max(1,Math.ceil(length/limit));
   return Array.from({length:count},(_,i)=>({
     from:round(i*length/count),to:round((i+1)*length/count),index:i,count
   }));
 }
 // Each physical piece belongs to exactly one detail. Adjacent windows may overlap.
 function detailWindows(row,breadth){
   // A continuous strip beside a short deck must already fit on one page.
   // Include the neighbours if they remain legible at that same scale.
   if(row.height<=400&&row.pieces.length<=6&&row.pieces.some(p=>p.strip&&p.y===0&&p.length===row.height)&&
      row.pieces.every(p=>Math.min(p.length,p.width)>=(p.strip?11:35))&&breadth<=200)
     return [{from:0,to:row.height,index:0,count:1}];
   if(windows(row.height,breadth).length===1)return windows(row.height,breadth);
   const limit=Math.max(140,Math.min(245,breadth*1.65)),bands=[];
   const ordered=row.pieces.slice().sort((a,b)=>a.y-b.y||a.x-b.x);
   for(const p of ordered){
     const end=round(p.y+p.length);
     let b=bands.at(-1);
     if(!b||b.slots.size>=12||round(Math.max(end,b.to)-b.from)>limit){
       b={from:p.y,to:end,slots:new Set()};bands.push(b);
     }
     b.to=Math.max(b.to,end);b.slots.add(p.x+','+p.y);
   }
   return bands.map((b,index)=>({...b,index,count:bands.length}));
 }
 const visible=(piece,b)=>b.slots&&piece.position?b.slots.has(piece.x+','+piece.y):
   piece.y<b.to&&round(piece.y+piece.length)>b.from;
 function bandNote(b,length){
   return 'Ansicht '+(b.index+1)+' von '+b.count+'   ·   '+fmt(b.from,6)+' bis '+cm(b.to)+' von '+cm(length);
 }
 // V12 uses the position numbers of the entire offer.
 function printViews(row,w){
   const result=[];
   for(const band of detailWindows(row,w)){
     const list=row.pieces.filter(b=>visible(b,band)).sort((a,b)=>a.y-b.y||a.x-b.x);
     let view;
     for(const piece of list){
       const key=piece.position.id+'|'+piece.rotated+'|'+!!piece.strip+'|'+piece.role+'|'+piece.width+'|'+piece.length;
       if(!view||(!view.groups.has(key)&&view.groups.size>=6)){
         view={parts:[],groups:new Map()};result.push(view);
       }
       view.parts.push(piece);
       if(!view.groups.has(key))view.groups.set(key,{piece,count:0});
       view.groups.get(key).count++;
     }
   }
   for(const v of result){
     v.from=Math.min(...v.parts.map(b=>b.y));
     v.to=Math.max(...v.parts.map(b=>round(b.y+b.length)));
   }
   return result;
 }
 function fabricHeader(doc,o,sub,stock,n,total){
   const {text,line}=doc;
   doc.start('');
   text(42,32,'FREIRAUM',17,true);
   text(42,46,'Camping & Raumausstattung',8.5);
   text(553,39,'WERKSTATT · ZUSCHNITTPLAN',8.5,true,'right');
   line(42,55,553,55,.15,1);
   text(42,86,'Stoffzuschnitt · '+sub,19,true);
   text(42,109,o.customer.name,10.5,true,'left',164);
   text(216,109,(o.quote_no||'ohne Nr.')+' · '+o.title,10.5,true,'left',337);
   text(42,131,stock,13,true,'left',424);
   text(553,131,'Stoff '+n+' / '+total,10,true,'right',80);
   line(42,141,553,141,.15,.9);
   text(42,815,'FREIRAUM  ·  Stand '+o.revision,8.5,false,'left',300,.3);
 }
 function hatch(doc,x,y,w,h,prior,key=false){
   if(w<=0||h<=0)return;
   const {line,rect,text}=doc;
   rect(x,y,w,h,.98,null);
   for(let u=5;u<w+h;u+=6){
     const a=Math.max(0,u-h),b=Math.min(w,u);
     line(x+(prior?a:w-a),y+u-a,x+(prior?b:w-b),y+u-b,.56,.45);
   }
   rect(x,y,w,h,null,.35,'2 3',.7);
   if(key)return;
   const label=prior?'vorherige Ansicht':'folgende Ansicht';
   if(h>12&&w>53){
     const size=Math.min(w-3,83);
     rect(x+(w-size)/2,y+h/2-5,size,10,1,null);
     text(x+w/2,y+h/2+2.6,label,8,true,'center',size-2);
   }else if(w>12&&h>56){
     rect(x+w/2-5,y+(h-Math.min(84,h))/2,10,Math.min(84,h),1,null);
     text(x+w/2+3,y+h/2,label,8,true,'center',h-3,.15,true);
   }else return label;
 }
 function printPiece(doc,b,tag,x,y,s,detail,inside){
   const {rect,text,arrow}=doc, W=b.width*s,H=b.length*s;
   if(b.strip){
     rect(x,y,W,H,.79,.13,'5 3',.9);
     const label=tag+' · '+(b.rotated?dims(b.width,b.length):dims(b.length,b.width))+' cm';
     text(x+W/2+(H>W?2:0),y+H/2+(H>W?0:2),label,Math.min(detail?10:8,Math.min(W,H)*.62),true,'center',Math.max(1,Math.max(W,H)-3),.12,H>W);
     return;
   }
   const layers=cutLayers(b);
   const [dx,dy,pw,ph]=layers.find(l=>l.key==='plate').rect;
   const X=x+dx*s,Y=y+dy*s,w=pw*s,h=ph*s;
   rect(X,Y,w,h,.92,detail?.17:null,'',.85);
   if(detail){
     for(const l of layers){
       const [u,v,a,bh]=l.rect;
       if(['kett','schuss'].includes(l.key))rect(x+u*s,y+v*s,a*s,bh*s,.85,.58,'2 2',.5);
       if(l.key==='nose')rect(x+u*s,y+v*s,a*s,bh*s,.79,.36,'2 2',.55);
       if(['foam','thickness','allowance'].includes(l.key)&&Math.min(W,H)>60)
         rect(x+u*s,y+v*s,a*s,bh*s,null,.63,l.key==='foam'?'1 2':l.key==='thickness'?'4 2 1 2':'6 2',.42);
     }
   }
   rect(x,y,W,H,null,.13,'5 3',detail?.95:.7);
   const inner=detail&&inside&&Math.min(W,H)>29;
   if(inner){
     const a=Math.min(9,W/6,H/6);
     text(x+a+1,y+(H-a)/2,fmt(b.length,6)+(H>76?' cm':''),a,true,'center',H-a-5,.1,true);
     text(x+(W+a)/2,y+H-3,fmt(b.width,6)+(W>76?' cm':''),a,true,'center',W-a-5);
   }
   const margin=inner?11:0;
   const inPlate=w>10&&h>14&&dx*s>=margin&&H-(dy+ph)*s>=margin;
   const cw=inPlate?w:W-margin,ch=inPlate?h:H-margin;
   const cx=inPlate?X+w/2:x+margin+cw/2,cy=inPlate?Y+h/2:y+ch/2;
   const size=Math.min(detail?12:8,cw/(tag.length*.64+0.25),ch*.38);
   const len=Math.min(detail?17:11,ch*.44,cw*.68);
   text(cx,cy-size*.16,tag,size,true,'center',cw*.94);
   arrow(cx,cy+ch*.23>cy+len*.65?cy+len*.65:cy+ch*.23,len,b.rotated);
 }
 function printKeys(doc,v,number){
   const {text,rect,line}=doc,rows=[...v.groups.values()],one=rows.length===1;
   const vals=rows[0].piece.strip?[['Bodenstreifen','Muster frei']]:boxRows(rows[0].piece.position);
   const tab=(x,y,values,cols,end,bold,size)=>values.forEach((t,i)=>text(x+cols[i],y,t,size,bold,'left',(cols[i+1]??end)-cols[i]-3));
   const bottom=one?224+vals.length*16:220+rows.length*16;
   rect(35,185,235,Math.max(86,42+rows.length*16),null,.64);
   rect(279,185,275,Math.max(86,bottom-185+10),null,.64);
   text(42,199,'Positionen',10,true);
   text(263,199,'je Ausführung',8,false,'right',118);
   text(287,199,'Legende',10,true);
   const a=[0,42,77,150],c=[0,30,63,96,128,192];
   tab(42,215,['Pos.','Stück¹','Schnitt B × L',rows.every(r=>r.piece.strip)?'Art':rows.some(r=>r.piece.strip)?'Platte L × B / Art':'Platte L × B'],a,222,true,8);
   line(42,220,263,220);
   if(one){
     vals.forEach(([k,z],j)=>{
       text(287,219+16*j,k,9.5,false,'left',121);
       text(416,219+16*j,z,9.5,true,'left',129);
     });
   }else{
     tab(287,215,['Pos.','Schaum','Stärke','Zugabe','Kett / Schuss','Nase / Form'],c,260,true,8);
     line(287,220,546,220);
   }
   rows.forEach(({piece:b,count},j)=>{
     const p=b.position,y=234+j*16,id=(b.strip?'B ':'')+number(p);
     tab(42,y,[id+(b.rotated?' · 90°':''),String(count),dims(b.width,b.length),b.strip?(b.role||'Bodenstreifen'):Freiraum.hasPlate(p)?dims(p.length,p.width):'—'],a,222,false,9);
     if(!one){
       const m=Freiraum.size(p),nose=[];
       if(m.length>p.length)nose.push('L '+fmt(round(m.length-p.length),6));
       if(m.width>p.width)nose.push('B '+fmt(round(m.width-p.width),6));
       if(p.backrest)nose.push('O/U '+p.top_cm+'/'+p.bottom_cm);
       if(b.strip){text(287,y,id+'   '+(b.role||'Bodenstreifen')+' · Muster frei',8.8);return;}
       tab(287,y,[id,fmt(p.foam_height,6),fmt(p.plate_thickness,6),fmt(p.allowance,6),fmt(p.fabric.rapport_kett||0,6)+' / '+fmt(p.fabric.rapport_schuss||0,6),nose.join(' · ')||'–'],c,260,false,8.8);
     }
   });
   return Math.max(271,bottom+10);
 }
 function fabric(o,groups){
   const doc=booklet(o,'Stoffzuschnitt'),{text,dim,line,rect}=doc;
   for(const [gi,g] of groups.entries()){
     const w=+g.fabric.width,plan=g.q.layout||g.chosen,stock=stockName(g.fabric);
     const header=sub=>fabricHeader(doc,o,sub,stock,gi+1,groups.length);
     header('Übersicht');
     if(!plan||!g.q.valid){
       text(42,183,plan?'Vorrat oder Bestellung zu kurz':'Keine bestätigte Variante',14,true);
       text(42,210,plan?'Für diese Länge liegt kein ausführbarer Plan vor.':g.result.status==='ok'?'Bitte in der Übersicht eine Variante bestätigen.':g.result.message,10);
       table(doc,258,'Zugehörige Positionen',['Pos.','Bezeichnung','Stück'],[42,98,492],g.items.map(p=>['P'+p.seq,title(p),p.quantity]),()=>{header('Übersicht');return 195;});
       continue;
     }
     Freiraum.assertPlan(plan,w);
     const all=plan.rows.flatMap(row=>row.pieces.map(b=>({...b,y:round(row.y+b.y)})));
     const number=p=>'P'+p.seq;
     const reserve=g.q.manual?(g.q.remaining??g.q.reserve):0,total=round(plan.length+reserve);
     const qty=g.stock?g.fabric.available_length/100:g.qty;
     const facts=[['Stoffbreite',cm(w)],['Schnittbedarf',cm(g.chosen.length)],[g.stock?'Vorrat':'Bestellung',qty==null?'offen':fmt(qty,6)+' lfm'],['Zuschnitte',all.length+' Stück']];
     facts.forEach(([label,v],i)=>{
       const x=[42,162,315,442][i];text(x,167,label,9);text(x,187,v,13,true,'left',110);
     });
     // Leave a full line between a small outside reserve and the strip total.
     const scale=Math.min(440/w,(g.q.strips?470:491)/total),X=297.5-w*scale/2,Y=243;
     dim(X,225,w*scale,cm(w)+' Stoffbreite');
     dim(X-24,Y,total*scale,cm(total)+' Gesamtlänge',true);
     for(const b of all)printPiece(doc,b,number(b.position),X+b.x*scale,Y+b.y*scale,scale,false,false);
     rect(X,Y,w*scale,total*scale,null,.12,'',1);
     if(reserve){
       const y=Y+plan.length*scale;line(X,y,X+w*scale,y,.2,.7,'4 3');
       if(reserve*scale>=14&&w*scale>52)text(297.5,y+reserve*scale/2+2.6,cm(reserve)+' Reserve',8,true,'center',w*scale-3);
       else text(297.5,Y+total*scale+16,cm(reserve)+' Endreserve',9,true,'center');
     }else if(!g.q.manual)text(297.5,Y+total*scale+16,'Endreserve offen',9,true,'center');
     if(g.stock)text(42,771,'Verwendet '+cm(plan.length)+' · verbleibender Vorrat '+cm(round(g.q.available-plan.length)),9,true);
     if(g.q.strips)text(42,751,'B = Bodenstreifen · '+g.q.strips.length+' Stück · inklusive Streifen belegt '+cm(plan.length),9,true);
     if(g.items.some(p=>Freiraum.patterned(p.fabric)))text(553,783,'Muster am Werktisch ausrichten',8.5,true,'right');
     text(42,792,'P = Angebotsposition  ·  Pfeil nach unten 0° / rechts 90°  ·  Maße in cm',9);
     const sectionsList=sections(plan,w);
     for(const [j,section] of sectionsList.entries()){
       const {row,count,free}=section,views=printViews(row,w);
       const owners=new Map(views.flatMap((v,i)=>v.parts.map(b=>[b,i])));
       for(const [i,v] of views.entries()){
         header('Detail');
         const single=v.parts.length===1,final=j===sectionsList.length-1&&i===views.length-1;
         const caption=views.length>1?'Ansicht '+(i+1)+' / '+views.length:
           single?(v.parts[0].strip?'Bodenstreifen · ':'')+title(v.parts[0].position):v.parts.every(b=>b.strip)?'Bodenstreifen':v.parts.some(b=>b.strip)?'Deckblatt und Bodenstreifen':'';
         text(42,163,caption,13,true,'left',310);
         text(553,163,'Maße in cm',9,true,'right',185);
         const bottom=printKeys(doc,v,number),top=bottom+88;
         text(297.5,bottom+30,i?'Fortsetzung':count+' ×',i?16:21,true,'center');
         text(553,bottom+25,'¹ je Ausführung',8,false,'right',155);
         const h=v.to-v.from,extra=final?reserve:0;
         const s=Math.min(389/w,(741-top-(extra?44:0))/(h+extra));
         const x=297.5-w*s/2,yy=y=>top+(y-v.from)*s,end=yy(v.to);
         dim(x,top-20,w*s,cm(w)+' Stoffbreite');
         const main=v.parts.slice().sort((a,b)=>b.length-a.length||a.x-b.x)[0];
         dim(x-19,yy(main.y),main.length*s,cm(main.length)+' Schnitt',true);
         const notes=new Set();
         for(const b of row.pieces){
           const owner=owners.get(b);
           if(i===owner)continue;
           const a=Math.max(v.from,b.y),z=Math.min(v.to,round(b.y+b.length));
           if(z<=a)continue;
           const n=hatch(doc,x+b.x*s,yy(a),b.width*s,(z-a)*s,owner<i);
           if(n)notes.add(n);
         }
         for(const b of v.parts)printPiece(doc,b,number(b.position),x+b.x*s,yy(b.y),s,true,!single);
         line(x,top,x,end,.12,1);line(x+w*s,top,x+w*s,end,.12,1);
         if(!v.from)line(x,top,x+w*s,top,.12,1);
         if(v.to===row.height)line(x,end,x+w*s,end,.12,1);
         const strip=free.filter(a=>a.y<v.to&&round(a.y+a.length)>v.from).sort((a,b)=>b.width-a.width||b.length-a.length)[0];
         const simple=single&&main.x===0&&views.length===1;
         if(simple&&(!strip||Math.min(main.width,strip.width)*s>65)){
           dim(x,end+13,main.width*s,cm(main.width)+' Schnitt',false,true);
           if(strip)dim(x+strip.x*s,end+13,strip.width*s,cm(strip.width)+' Rest',false,true);
         }else{
           if(single)text(Math.min(x,145),end+23,cm(main.width)+' Schnittbreite',9,true,'left',115);
           if(strip){
             const a=x+strip.x*s,z=a+strip.width*s,y=yy((Math.max(strip.y,v.from)+Math.min(strip.y+strip.length,v.to))/2);
             line(a,y,z,y,.4,.6);line(a,y-3,a,y+3);line(z,y-3,z,y+3);
             const u=(a+z)/2;
             if(strip.y+strip.length>=v.to)line(u,y,u,end+10,.35,.55);
             else {text(u,y-4,'R',8,true,'center',Math.min(10,z-a));}
             text(Math.max(320,Math.min(510,u)),end+23,(strip.y+strip.length<v.to?'R · ':'')+cm(strip.width)+' Rest',9,true,'center',112);
           }
         }
         if(extra){
           rect(x,end+36,w*s,extra*s,null,.15);
           text(297.5,end+36+(extra*s>=13?extra*s/2+3:extra*s+12),cm(extra)+' Endreserve · 1 ×',9,true,'center',Math.max(140,w*s-3));
         }
         let keyX=42;
         for(const label of notes){
           hatch(doc,keyX,769,20,11,label==='vorherige Ansicht',true);
           text(keyX+25,778,label,8,true,'left',95);
           keyX+=126;
         }
         const post=[...new Set(v.parts.map(b=>number(b.position)))].join(' · ');
         text(42,798,'P = Angebotsposition  /  '+post,8.5,false,'left',290);
         if(views.length>1){
           text(455,798,'Fein = Zuschläge',8,false,'right',86);
           line(467,795,507,795,.13,.95,'5 3');
           text(553,798,'Schnitt',8,false,'right',42);
         }else text(553,798,'Fein = Zuschläge · gestrichelt = Schnitt',8,false,'right',209);
       }
     }
   }
   return doc.done();
 }
 return {plates,fabric,printViews,gaps,sections,windows,detailWindows,visible,bandNote};
})();
const platesPDF=Workshop.plates,fabricPDF=Workshop.fabric;
