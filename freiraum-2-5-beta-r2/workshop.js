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
     const key=JSON.stringify([row.height,row.pieces.map(p=>[p.position.id,p.x,p.y,p.width,p.length,p.rotated])]);
     if(parts.at(-1)?.key===key)parts.at(-1).count++;
     else parts.push({key,row,count:1,free:gaps(row.pieces,w,row.height)});
   }
   return parts;
 }
 function diagram(doc,pieces,free,breadth,length,reserve,top,space,overview){
   const {rect,text,dim,line,arrow,measure,short}=doc;
   const total=round(length+reserve),scale=Math.min(233/breadth,space/total);
   const w=breadth*scale,h=length*scale,H=total*scale,cx=194,x=cx-w/2,y=top;
   dim(x,y-14,w,'Stoffbreite '+cm(breadth));
   const label=cm(total)+(overview?' Gesamtlänge':' Abschnitt');
   const callout=measure(label,9.5,true)+4>H;
   const narrow=!overview&&w<=130&&pieces.length>1;
   dim(x-(narrow?59:14),y,H,callout?'':label,true);
   if(callout)text(cx,y+H+(overview?17:53),label,9.5,true,'center');
   rect(x,y,w,H,null,.38);
   for(const [slot,piece] of pieces.entries()){
     const p=piece.position,X=x+piece.x*scale,Y=y+piece.y*scale,W=piece.width*scale,L=piece.length*scale;
     const plate=cutLayers(piece).find(a=>a.key==='plate').rect;
     const [dx,dy,pw,ph]=plate.map(v=>v*scale),px=X+dx+pw/2,py=Y+dy+ph/2;
     rect(X+dx,Y+dy,pw,ph,.89,.49,'',Math.min(.7,pw/10,ph/10));
     rect(X,Y,W,L,null,.1,'4 2.6',Math.min(1,W/12,L/12));
     const direction=piece.rotated,caption=title(p),large=pw>=59&&ph>=61;
     const tag=pieces.length>1?'P'+p.seq+' · '+caption:caption;
     const usable=Math.min(pw-6,180);
     if(large){
       text(px,py-12,short(tag,usable,9.5,true),9.5,true,'center',usable);
       if(ph>=77&&pw>=82)text(px,py+1,'Platte '+dims(p.length,p.width),8,false,'center',usable);
     }else if(pw>27&&ph>29)text(px,py-4,'P'+p.seq,8.5,true,'center',pw-3);
     else if(narrow&&L>=13){
       const atLeft=piece.x===0;
       const edge=atLeft?x:x+w;
       const sign=atLeft?-1:1;
       const visible=atLeft||!pieces.some(b=>b.x>piece.x&&b.y<=piece.y+piece.length/2&&b.y+b.length>piece.y+piece.length/2);
       if(visible){
         line(atLeft?X:X+W,Y+L/2,edge+sign*7,Y+L/2,.45,.5);
         text(edge+sign*10,Y+L/2+3,'P'+p.seq,8.5,true,atLeft?'right':'left',34);
       }
     }
     const len=Math.min(19,(direction?pw:ph)*(large?.26:.38),Math.min(pw,ph)*1.25);
     const ay=large?py+(ph>=77?16:10):ph>29&&pw>27?py+6:py;
     arrow(px,ay,len,direction);
     // Label in the actual white margin when there is room, otherwise use
     // the coordinate list. Never write through an adjacent piece.
     const bw=cm(piece.width),bl=cm(piece.length);
     const bottom=L-dy-ph;
     if(bottom>=12&&W>measure(bw,8.5,true)+5)text(X+W/2,Y+L-bottom/2+3,bw,8.5,true,'center',W-4);
     if(dx>=12&&L>measure(bl,8.5,true)+5)text(X+dx/2+3,Y+L/2,bl,8.5,true,'center',L-4,.15,true);
   }
   for(const r of free){
     const X=x+r.x*scale,Y=y+r.y*scale,W=r.width*scale,L=r.length*scale;
     const label=cm(r.width);
     if(W>measure(label,8.5,true)+6&&L>=30){
       text(X+W/2,Y+L/2-3,'frei',8,false,'center',W-4,.36);
       text(X+W/2,Y+L/2+10,label,8.5,true,'center',W-4);
     }
   }
   if(reserve>0){
     rect(x,y+h,w,H-h,null,.46,'2 2');
     if(H-h>=12&&w>90)text(cx,y+(h+H)/2+3,cm(reserve)+' Endreserve',8.5,true,'center',w-4);
   }
   let end=y+H;
   if(!overview){
     const edge=[...pieces,...free].filter(b=>round(b.y+b.length)===round(length)).sort((a,b)=>a.x-b.x);
     for(const b of edge){
       const X=x+b.x*scale,W=b.width*scale;
       if(W>measure(cm(b.width),9.5,true)+3){
         dim(X,end+12,W,cm(b.width),false,true);
         if(!b.position)text(X+W/2,end+36,'frei',8,false,'center',W-2);
       }else{line(X,end+12,X+W,end+12);line(X,end+9,X,end+15);}
     }
     end+=39;
   }
   if(callout)end+=19;
   text(left+14,end+20,'Gestrichelt = Schnittkante   ·   Grau = Platte',8.6,false,'left',282,.28);
   return end+22;
 }

 function boxRows(p){
   const data=[['Platte L × B',dims(p.length,p.width)+' cm'],['Schaumstärke',cm(p.foam_height)],
     ['Plattenstärke',cm(p.plate_thickness)],['Zugabe',cm(p.allowance)]];
   const m=Freiraum.size(p);
   for(const [k,v] of [['Kett',p.fabric.rapport_kett],['Schuss',p.fabric.rapport_schuss],
        ['Polsternase L',round(m.length-p.length)],['Polsternase B',round(m.width-p.width)]]){
     if(v>0)data.push([k,cm(v)]);
   }
   if(p.backrest)data.push(['Formlehne O / U',p.top_cm+' / '+p.bottom_cm+' cm']);
   return data;
 }
 function cards(doc,pieces,breadth,length){
   const bins=new Map();
   for(const {position:p} of pieces){
     const values=boxRows(p),key=JSON.stringify(values);
     if(!bins.has(key))bins.set(key,{positions:new Set(),values});
     bins.get(key).positions.add(p.seq);
   }
   return [...bins.values()].flatMap(({positions,values})=>{
     const lines=doc.wrap([...positions].join(', '),99,9,true),result=[];
     for(let i=0;i<lines.length;i+=5)result.push([
       ...lines.slice(i,i+5).map((s,j)=>[j?'':'Positionen',s]),
       ['Stoffbreite',cm(breadth)],['Abschnittslänge',cm(length)],...values]);
     return result;
   });
 }
 function drawCard(doc,x,y,rows){
   const {rect,text,line}=doc,h=34+rows.length*17;
   rect(x,y,192,h,1,.46);
   text(x+9,y+17,'Maße zum Abschnitt',11,true);
   rows.forEach(([key,value],i)=>{
     const baseline=y+36+i*17;
     text(x+9,baseline,key,9,key==='Positionen','left',72);
     text(x+183,baseline,value,9,true,'right',99);
     if(i+1<rows.length)line(x+9,baseline+5,x+183,baseline+5,.82,.45);
   });
   return y+h;
 }
 function details(doc,g,section,index,count,fabric){
   const {row,count:times,free}=section,{start,text}=doc;
   const tag=['Abschnitt',(index+1)+' von '+count];
   const more=()=>{start('Detail · Fortsetzung',tag,fabric);
     text(left,199,'Fortsetzung der Angaben zum selben Abschnitt. Keine weitere Wiederholung.',9,true);return 226;};
   start('Detail',tag,fabric);
   text(194,211,times+' ×',19,true,'center');
   const tall=row.height>g.fabric.width*1.75;
   const bottom=diagram(doc,row.pieces,free,g.fabric.width,row.height,0,250,tall?448:232,false);
   const boxes=cards(doc,row.pieces,g.fabric.width,row.height);
   let y=195;
   while(boxes.length&&y+34+boxes[0].length*17<(tall?763:579))y=drawCard(doc,361,y,boxes.shift())+8;
   y=Math.max(y,bottom)+14;
   const grouped=new Map();
   for(const b of row.pieces){
     const p=b.position,key=JSON.stringify([p.id,p.seq,b.rotated,b.width,b.length]);
     if(grouped.has(key)){grouped.get(key)[1]++;continue;}
     grouped.set(key,[p.seq+' · '+title(p)+' ('+(b.rotated?'90°':'0°')+')',1,dims(b.width,b.length),dims(p.length,p.width),
       fmt(p.foam_height,6),fmt(p.plate_thickness,6),fmt(p.allowance,6)]);
   }
   y=table(doc,y,'Teile je Abschnitt (cm)',['Position','Anzahl','Schnitt B × L','Platte L × B','Schaum','Stärke','Zugabe'],
     [42,178,225,316,401,453,502],[...grouped.values()],more);
   if(row.pieces.length>1||free.length){
     const offsets=[...row.pieces.map((p,i)=>['Teil '+(i+1)+' · Pos. '+p.position.seq,p]),
       ...free.map((r,i)=>['Frei '+(i+1),r])];
     y=table(doc,y,'Lage ab der linken oberen Ecke des Abschnitts',['Teil oder freie Fläche','Ab links','Ab oben','Breite','Länge'],
      [42,213,302,388,475],offsets.map(([label,p])=>[label,cm(p.x),cm(p.y),cm(p.width),cm(p.length)]),more);
   }
   while(boxes.length){
     y=more();
     for(let j=0;j<2;j++){
       let top=y;
       while(boxes.length&&top+34+boxes[0].length*17<=775)top=drawCard(doc,left+j*255,top,boxes.shift())+10;
     }
   }
 }
 function fabric(o,groups){
   const doc=booklet(o,'Stoffzuschnitt'),{text,rect,line,start}=doc;
   for(const [i,g] of groups.entries()){
     const f=g.fabric,v=g.chosen,tag=['Stoff',(i+1)+' von '+groups.length];
     const stock=stockName(f),fabric='Stoff '+(i+1)+' · '+stock;
     const more=()=>{start('Übersicht · Fortsetzung',tag,fabric);return 198;};
     const y=start('Übersicht',tag)+13;
     rect(left,y,width,66,.95,null);rect(left,y,3,66,.48,null);
     text(left+12,y+19,stock,12,true,'left',width-24);
     const confirmed=v&&g.q.valid&&g.q.manual;
     const reserve=confirmed?g.q.reserve:0;
     const amount=g.stock?f.available_length/100:g.qty;
     const facts=[['STOFFBREITE',cm(f.width)],['SCHNITTBEDARF',v?cm(v.length):'offen'],
       [g.stock?'VORRAT':'BESTELLUNG',amount==null?'offen':fmt(amount,6)+' lfm'],
       ['ENDRESERVE',confirmed?cm(reserve):'offen']];
     facts.forEach(([k,value],j)=>{
       const x=left+12+125*j;
       text(x,y+39,k,8,false,'left',114,.36);text(x,y+54,value,10.5,true,'left',114);
     });
     text(left,y+91,'Schnittmuster',13,true);
     if(!v||!g.q.valid){
       text(left,y+122,!v?'Keine bestätigte Variante':'Vorrat oder Bestellung zu kurz',12,true);
       const reason=!v?(g.result.status==='ok'?'In der Übersicht eine Variante wählen und bestätigen.':g.result.message):
          'Für die verfügbare Länge liegt kein ausführbarer Plan vor.';
       text(left,y+145,reason,10,false,'left',width);
       table(doc,y+185,'Zugehörige Positionen',['Pos.','Bezeichnung','Stück'],[42,98,492],
        g.items.map(p=>[p.seq,title(p),p.quantity]),more);
       continue;
     }
     Freiraum.assertPlan(v,f.width);
     const parts=sections(v,f.width);
     const all=v.rows.flatMap(row=>row.pieces.map(p=>({...p,y:round(p.y+row.y)})));
     const free=parts.flatMap(s=>Array.from({length:s.count},(_,n)=>s.free.map(r=>({...r,y:round(s.row.y+n*s.row.height+r.y)}))).flat());
     const bottom=diagram(doc,all,free,f.width,v.length,reserve,y+130,348,true);
     const sx=357;
     text(sx,y+116,'Bahnaufteilung',11,true);
     const notes=[['Zuschnitte',all.length+' Stück'],['Schnittbedarf',fmt(v.length/100,6)+' lfm'],
       ['Abschnitte',parts.reduce((n,s)=>n+s.count,0)],['Endreserve',confirmed?cm(reserve):'offen']];
     notes.forEach(([k,value],j)=>{
       const yy=y+140+j*19;
       text(sx,yy,k,9);text(right,yy,value,9.5,true,'right',96);line(sx,yy+5,right,yy+5,.81,.45);
     });
     let yy=y+231;
     const lines=[
       !confirmed?'Bestellmenge offen. Die Darstellung zeigt nur den Schnittbedarf.':
       reserve?'Endreserve einmal am Bahnende, '+dims(f.width,reserve)+' cm (B × L).':'Keine zusätzliche Endreserve.',
       free.length?'Freie Rechtecke sind in den Details je Abschnitt einzeln bemaßt.':'Keine freien Restflächen im Schnittbereich.',
       Freiraum.patterned(f)?'Musterübergänge von Hand ausrichten.':'',
       'Pfeil nach unten = 0°, nach rechts = 90°.'];
     for(const note of lines.filter(Boolean)){
       for(const t of doc.wrap(note,192,9)){text(sx,yy,t,9);yy+=12;}
       yy+=6;
     }
     const list=parts.map(({row,count},j)=>[j+1,count+' ×',cm(row.height),cm(row.y),cm(round(row.y+count*row.height))]);
     table(doc,Math.max(yy,bottom)+21,'Reihenfolge auf der Stoffbahn',['Abschnitt','Anzahl','Länge je Abschnitt','Beginn','Ende'],
       [42,124,200,355,458],list,more);
     parts.forEach((part,j)=>details(doc,g,part,j,parts.length,fabric));
   }
   return doc.done();
 }
 return {plates,fabric,gaps,sections};
})();
const platesPDF=Workshop.plates,fabricPDF=Workshop.fabric;
