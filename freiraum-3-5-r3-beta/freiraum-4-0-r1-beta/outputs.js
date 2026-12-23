'use strict';
// Browser-only binary writers for offline use. ZIP store, UTF-8 filenames.
const bytes=s=>new TextEncoder().encode(s);
function base64Bytes(uri){return Uint8Array.from(atob(uri.split(',')[1]),c=>c.charCodeAt(0));}
function concat(parts){
 const result=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));let at=0;
 for(const part of parts){result.set(part,at);at+=part.length;}return result;
}
function zip(files){
 const table=Array.from({length:256},(_,v)=>{for(let i=0;i<8;i++)v=v&1?0xedb88320^(v>>>1):v>>>1;return v;});
 const u16=v=>[v&255,v>>>8&255],u32=v=>[...u16(v),...u16(v>>>16)];
 const local=[],entries=[];let offset=0,central=0;
 const now=new Date(),day=(now.getFullYear()-1980)*512+(now.getMonth()+1)*32+now.getDate(),time=now.getHours()*2048+now.getMinutes()*32+(now.getSeconds()>>1);
 for(const {path,body} of files){
   const name=bytes(path);let crc=-1;
   for(const b of body)crc=(crc>>>8)^table[(crc^b)&255];
   const shared=[20,0,0,8,0,0,...u16(time),...u16(day),...u32(~crc),...u32(body.length),...u32(body.length),...u16(name.length),0,0];
   const header=Uint8Array.from([80,75,3,4,...shared,...name]);
   const entry=Uint8Array.from([80,75,1,2,20,0,...shared,...Array(10).fill(0),...u32(offset),...name]);
   local.push(header,body);entries.push(entry);offset+=header.length+body.length;central+=entry.length;
 }
 must(files.length<65535&&offset+central<4294967295,'Paket zu groß. Einzeldateien verwenden.');
 return concat([...local,...entries,Uint8Array.from([80,75,5,6,0,0,0,0,...u16(files.length),...u16(files.length),...u32(central),...u32(offset),0,0])]);
}
async function outputGroups(o){
 const groups=Freiraum.groupFabrics(o.items,new Set([...Object.keys(o.cut_choices),...Object.keys(o.fabric_overrides)]));
 for(const g of groups){
   const saved=o.cut_choices[g.key],result=await solveForRestore(g);
   const chosen=saved?.input_key===Freiraum.planKey(g)?result.variants.find(v=>v.canonical===saved.canonical&&v.id===saved.id):null;
   const stock=g.fabric.mode==='provided',qty=stock?g.fabric.available_length/100:o.fabric_overrides[g.key];
   const q=Freiraum.quantities(g,chosen||{status:'open',length:null},qty);
   Object.assign(g,{result,chosen,q,qty:chosen&&q.manual&&q.valid&&!stock?qty:null,stock});
 }
 return groups;
}
function workbook(sheets){
 const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const col=i=>i<26?String.fromCharCode(i+65):col(Math.floor(i/26)-1)+col(i%26);
 const files=[],put=(path,s)=>files.push({path,body:bytes('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s)});
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const relations=rows=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rows.map(([kind,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${kind}" Target="${target}"/>`).join('')+'</Relationships>';
 put('_rels/.rels',relations([['officeDocument','xl/workbook.xml']]));
 put('xl/_rels/workbook.xml.rels',relations([...sheets.map((_,i)=>['worksheet','worksheets/sheet'+(i+1)+'.xml']),['styles','styles.xml']]));
 put('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
 [['workbook','sheet.main'],['styles','styles'],...sheets.map((_,i)=>['worksheets/sheet'+(i+1),'worksheet'])].map(([file,type])=>`<Override PartName="/xl/${file}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`).join('')+'</Types>');
 put('xl/workbook.xml',`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map((s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
 const fonts=['','<b/><color rgb="FFFFFFFF"/>','<b/><color rgb="FF20313A"/>','<b/><color rgb="FF903B22"/>'];
 const fills=['10191E','D9EAF4','F0F6FA','FFF1C7','E7E334'];
 const styles=[[0,0],[1,2],[2,3],[0,4],[3,5],[2,6],[0,0,4],[0,4,4]];
 put('xl/styles.xml',`<styleSheet xmlns="${ns}"><fonts count="4">${fonts.map((f,i)=>`<font>${f}<sz val="${i===1?16:11}"/><name val="Calibri"/></font>`).join('')}</fonts><fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length}">${styles.map(([font,fill,num])=>`<xf xfId="0" fontId="${font}" fillId="${fill}" borderId="0" numFmtId="${num||0}" applyFont="1" applyFill="1" applyAlignment="1" applyNumberFormat="1"><alignment vertical="center" wrapText="1" indent="1"/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
 for(const [i,s] of sheets.entries()){
   const merges=[],rows=s.rows.map((row,j)=>{
     const line=j+1,head=row.style,merge=head===1||head===5;
     if(merge)merges.push('A'+line+':'+col(s.widths.length-1)+line);
     const h=merge?34:Math.max(28,...row.map((v,k)=>Math.min(405,Math.ceil(String(v??'').length/(s.widths[k]-4))*17+10)));
     return `<row r="${line}" ht="${h}" customHeight="1">${row.map((v,k)=>{
       const numeric=typeof v==='number'&&Number.isFinite(v);
       const st=head||(/^(offen|fehlt)/i.test(String(v))?4:numeric&&s.money?.includes(k)?6+j%2:j%2?3:0);
       return `<c r="${col(k)}${line}" s="${st}" ${numeric?`t="n"><v>${v}</v>`:`t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is>`}</c>`;
     }).join('')}</row>`;
   });
   put('xl/worksheets/sheet'+(i+1)+'.xml',`<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${s.freeze||3}" topLeftCell="A${(s.freeze||3)+1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.widths.map((n,i)=>`<col min="${i+1}" max="${i+1}" width="${n}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.map(r=>`<mergeCell ref="${r}"/>`).join('')}</mergeCells><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`);
 }
 return zip(files);
}
const titleRow=v=>Object.assign([v],{style:1}),sectionRow=v=>Object.assign([v],{style:5}),headerRow=(...v)=>Object.assign(v,{style:2});
const positions=items=>items.map(p=>p.seq).join(', ');
const foamRow=(o,p,books)=>books[o.catalog_versions?.foam]?.records.find(x=>x.id===p.foam_article);
const sizes=p=>[p.length,p.width,p.plate_thickness].map(n=>fmt(n,6)).join(' × ')+' cm';
const yesNo=b=>b?'Ja':'Nein';
function materialSheets(o,groups,books){
 const rows=[titleRow('FREIRAUM   /   Materialbestellung'),['Kunde',o.customer.name,'Angebot',o.quote_no||'offen','Projekt',o.title,'Status',deliveryLabel(o)]];
 const header=()=>headerRow('Pos.','Material','Bezeichnung / Qualität','Farbe / Ausführung','Bestellmenge','Einheit','Lieferant','Für Positionen','Bemerkung');
 let n=0;
 for(const type of ['Stoff','Schaum','Platte',...(o.items.some(Freiraum.zipped)?['Zubehör']:[])]){
   rows.push(sectionRow(type),header());const first=n;
   if(type==='Stoff'){
     for(const g of groups.filter(g=>!g.stock)){
       const f=g.fabric;
       rows.push([++n,type,[f.collection,f.cloth].filter(Boolean).join(' · ')||f.name,[f.color,fmt(f.width)+' cm'].filter(Boolean).join(' · '),g.qty??'offen','lfm',f.supplier||'offen',positions(g.items),g.qty==null?'Bestellung offen · '+needText(g):g.items.map(p=>p.remark).filter(Boolean).join(' · ')]);
     }
     for(const p of o.items.filter(Freiraum.needsFabric))rows.push([++n,type,'offen','','offen','lfm','offen',p.seq,'Stoffauswahl fehlt']);
   }
   if(type==='Schaum')for(const p of o.items.filter(p=>p.foam_mode==='new')){
     const m=Freiraum.size(p),row=foamRow(o,p,books),issue=Freiraum.missing(p);
     rows.push([++n,type,row?.name||'offen',issue?'Maße offen':[m.length,m.width,p.foam_height].map(n=>fmt(n,6)).join(' × ')+' cm · '+(p.r1&&p.backrest?'Formschaum':p.foam_kind||'Verarbeitung offen'),issue||!row?'offen':p.quantity,'Stk.',row?.raw.Lieferant||'offen',p.seq,[issue,p.label,p.remark,p.backrest?'Oben / unten '+p.top_cm+' / '+p.bottom_cm+' cm':''].filter(Boolean).join(' · ')]);
   }
   if(type==='Zubehör')for(const p of o.items)for(const x of accessories(p,books[workVersion(o)]?.records||[])){
     if(!x.provided)rows.push([++n,type,x.name,'',x.quantity,x.unit,'',p.seq,p.remark]);
   }
   if(type==='Platte')for(const g of plateGroups(o.items.filter(p=>p.plate_mode==='new')))rows.push([++n,type,'Plattenzuschnitt',sizes(g.items[0]),g.quantity,'Stk.','offen',positions(g.items),g.items.map(p=>p.remark).filter(Boolean).join(' · ')]);
   if(first===n)rows.push(['','Kein Bedarf']);
 }
 return [{name:'Materialbestellung',widths:[11,24,32,32,20,16,26,22,42],rows,freeze:2}];
}
function surveySheets(o,groups,books){
 const c=o.customer,v=displayTotals(o),amt=x=>x==null?'offen':Number(x),num=x=>x==null||x===''?'':Freiraum.n(x);
 const ref=()=>[titleRow('FREIRAUM   /   '+o.title),['Angebot',o.quote_no||'offen','Stand',o.revision]];
 const info=[titleRow('FREIRAUM   /   Kunde und Angebot'),headerRow('Angabe','Wert','Angabe','Wert'),['Kunde',c.name,'Projekt',o.title],['Titel',c.title,'Angebotsnummer',o.quote_no],['Anschrift',c.address,'Auftrag',o.order_no],['Kundennummer',c.number,'Übergabe',deliveryLabel(o)],['Telefon',c.phone,'Bearbeitung',processingLabel(o)],['E-Mail',c.email,'Abrechnung',o.billing],['Firma',c.company,'Revision',o.revision],['Vorname',c.first_name,'Nachname',c.last_name],['Formal',c.formal==null?'offen':yesNo(c.formal),'Bemerkung',o.remark],['Erstellt',o.created,'Geändert',o.updated],...materialNotes(o).map(x=>['Hinweis',x])];
 const measure=[...ref(),headerRow('Pos.','Art','Bezeichnung','Anzahl','Länge cm','Breite cm','Platte cm','Schaum cm','Nase Länge cm','Nase Breite cm','Oben cm','Unten cm','Ausführung','Bereich','Abrechnung','Bemerkung','Sonderformen','2. Nase Länge cm','2. Nase Breite cm','Reißverschluss','Keder','Teilung')];
 const mat=[...ref(),headerRow('Pos.','Stoff','Stoff vorhanden','Kett cm','Schuss cm','Bestellung lfm','Schaumqualität','Schaum vorhanden','Vlies','Platte vorhanden','Stoffbreite cm','Vorrat lfm','Zugabe cm','90° erlaubt','Verarbeitung','Gruppe Pos.','Bedarf','Variante','Stoffquelle','Schaumquelle')];
 const calc=[...ref(),headerRow('Bereich','Bezeichnung','Menge','Einheit','Einzelpreis €','Gesamt €','Positionen')];
 for(const p of o.items){
  const f=p.fabric,m=foamRow(o,p,books),g=groups.find(g=>g.items.includes(p)),stock=f.mode==='provided';
  measure.push([p.seq,p.work,p.label,p.quantity,p.length,p.width,p.plate_thickness,p.foam_height,num(p.nose_length_cm),num(p.nose_width_cm),num(p.top_cm),num(p.bottom_cm),executionLabel(p),o.work_areas.find(x=>x.id===p.area_id)?.name,p.billing,p.remark,[Freiraum.missing(p)||(p.nose?'Polsternase':''),p.backrest?(p.r1?'Formschaum':'Formlehne · rechteckig gerechnet'):''].filter(Boolean).join(' · '),num(p.nose_length2_cm),num(p.nose_width2_cm),
    Freiraum.zipped(p)?p.zip_mm+' mm · '+(p.zip_side==='width'?'Breite':'Länge')+' '+p[p.zip_side]+' cm':'',yesNo(p.keder),p.split?'Aus Pos. '+p.split.seq+' · '+p.split.quantity+' Stück':'']);
  mat.push([p.seq,f.name,yesNo(stock),f.rapport_kett,f.rapport_schuss,stock?'Bestand':!g?'offen':g.items[0]===p?g.qty??'offen':'siehe Pos. '+g.items[0].seq,m?.name||'—',p.execution==='K'?'—':yesNo(p.foam_mode==='existing'),yesNo(p.execution!=='K'),Freiraum.hasPlate(p)?yesNo(p.plate_mode==='existing'):'—',f.width,stock?f.available_length/100:'',p.allowance,yesNo(p.allow_rotation&&!Freiraum.fixed(p)),p.r1&&p.backrest?'Formschaum':p.foam_kind,g?positions(g.items):'',g?needText(g):'offen',g?.chosen?.id||'offen',f.source,m?.source]);
 }
 for(const [key,value] of Object.entries(v.areas))calc.push([key,'Bereichssumme brutto','','','',amt(value)]);
 for(const [label,x] of [['Brutto vor Rabatt',v.gross],['Rabatt brutto',o.discount],['Rabatt netto',v.net_discount],['Gesamt netto',v.net],['MwSt. 20 %',v.tax],['Gesamt brutto',v.total]])calc.push(['Summe',label,'','','',amt(x)]);
 calc.push(sectionRow('Einzelansätze   /   Brutto · Bereichssummen nach Rundung'));
 for(const g of groups)calc.push(['Stoff',g.fabric.name,g.stock?'Bestand':g.qty??'offen','lfm',g.stock?'—':sourceNumber(g.fabric.gross_vk)??'offen',g.qty==null?'offen':currencyNum(times(decimal(g.qty),decimal(g.fabric.gross_vk))),positions(g.items)]);
 const work=books[workVersion(o)]?.records||[];
 function service(version,i,billing,label){
  const rows=books[version]?.records||[],r=rows.filter(x=>['Pauschalen','Zusätze'].includes(x.sheet))[i],hourly=r?.sheet==='Pauschalen';
  const rate=hourly?sourceRate(rows,billing):r?.value,q=hourly?r.value:1;
  calc.push(['Extras',r?.name||'offen',q,hourly?'h':'einmalig',rate??'offen',currencyNum(times(decimal(q),decimal(rate))),label]);
 }
 let fleece=0;
 for(const p of o.items){
  const area=materialArea(p),m=foamRow(o,p,books),rate=sourceNumber(m?.raw.cmVK),e=plateEstimate(p,work);
  const areaNum=area?Number(area.n)/Number(area.d):null;
  if(areaNum==null)fleece=null;else if(fleece!=null&&p.execution!=='K')fleece+=areaNum;
  for(const x of autoRows(p,work))calc.push(['Arbeitszeit',x.name,asNumber(x.hours)??'offen','h',x.rate??'offen',currencyNum(x.amount),p.seq]);
  for(const x of accessories(p,work))calc.push(['Zubehör',x.name,x.quantity,x.unit,x.provided?'—':x.price??'offen',x.provided?'—':currencyNum(x.amount),p.seq]);
  if(p.r1&&p.backrest&&p.foam_mode==='new'){
    const block=foamCost(p,m);
    calc.push(['Schaum',(m?.name||'offen')+' · Formschaum',asNumber(block.amount)??'offen','m³',Freiraum.n(block.price)>0?Freiraum.n(block.price):'offen',currencyNum(block.cost),p.seq]);
  }else
  if(p.foam_mode==='new')calc.push(['Schaum',(m?.name||'offen')+' · '+p.foam_height+' cm',areaNum==null?'offen':areaNum*p.foam_height,'m² × cm',rate??'offen',p.foam_kind==='Normal'?currencyNum(times(area,decimal(p.foam_height),decimal(rate))):'offen',p.seq]);
  calc.push(['Arbeitszeit',(e?.size||'offen')+' · '+p.billing,e?e.hours*p.quantity:'offen','h',e?.rate??'offen',e?currencyNum(times(decimal(e.hours),decimal(e.rate),decimal(p.quantity))):'offen',p.seq]);
  for(const x of freeRows(p,books[p.position_services?.version]?.records||[])){
    calc.push(['Extras',x.name+' · frei',x.hours?Number(x.value.replace(',','.')):1,x.hours?'h':'einmalig',
      Number(String(x.rate).replace(',','.')),currencyNum(x.amount),p.seq]);
  }
  for(const i of p.position_services?.indices||[])service(p.position_services.version,i,p.billing,p.seq);
 }
 for(const [list,version] of [[o.extras,o.catalog_versions?.work],[o.extra_work_items,o.extra_work_version]])for(const [i,x] of Object.entries(list||{}))if(x.selected)service(version,i,o.billing,'Auftrag');
 calc.push(['Vlies',o.settings.vlies_waste+' % Verschnitt',fleece==null?'offen':fleece*(1+o.settings.vlies_waste/100),'m²',sourceNumber(fleecePrice(o,books))??'offen',amt(v.areas.Vlies)]);
 return [{name:'Kunde und Angebot',widths:[23,44,25,45],rows:info,freeze:2},{name:'Aufmaß',widths:[14,24,30,14,15,15,15,16,19,19,15,15,19,30,18,42,38,22,22,32,14,30],rows:measure},{name:'Material',widths:[14,40,20,14,14,20,28,21,14,20,19,15,15,16,19,22,32,30,36,30],rows:mat},{name:'Kalkulation',widths:[24,44,20,19,20,20,22],money:[4,5],rows:calc}];
}
function currencyNum(f){return f?Number(currency(cents(f))):'offen';}

async function deflated(data){
 if(typeof CompressionStream==='undefined')return null;
 try{
   const stream=new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
   const compressed=new Uint8Array(await new Response(stream).arrayBuffer());
   return compressed.length<data.length?compressed:null;
 }catch{return null;}
}
// Same E1 drawing and resolution. Prefer lossless RGB, including the original logo.
async function offerImage(canvas,c){
 const {width,height}=canvas;
 const jpeg=base64Bytes(canvas.toDataURL('image/jpeg',.94));
 if(typeof CompressionStream!=='undefined'){
   const rgba=c.getImageData(0,0,width,height).data;
   const rgb=new Uint8Array(width*height*3);
   for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}
   const compressed=await deflated(rgb);
   if(compressed&&compressed.length<jpeg.length)return {width,height,data:compressed,filter:'FlateDecode'};
 }
 return {width,height,data:jpeg,filter:'DCTDecode'};
}
// Fixed A4 media box. Render at 2.5 pixels per point to preserve device fonts offline.
function pdfImages(images){
 const chunks=[],offsets=[0];let length=0;
 const write=data=>{const b=typeof data==='string'?bytes(data):data;chunks.push(b);length+=b.length;};
 const obj=(i,s,b)=>{offsets[i]=length;write(i+' 0 obj\n'+s);if(b){write('\nstream\n');write(b);write('\nendstream');}write('\nendobj\n');};
 write('%PDF-1.4\n%äöü\n');obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
 obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
 images.forEach(({width,height,data,filter},i)=>{
  const id=3+3*i;
  obj(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.276 841.89] /Resources << /XObject << /Im ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);
  obj(id+1,`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${filter} /Length ${data.length} >>`,data);
  const stream=bytes('q 595.276 0 0 841.89 0 0 cm /Im Do Q');
  obj(id+2,'<< /Length '+stream.length+' >>',stream);
 });
 const xref=length;write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 for(const n of offsets.slice(1))write(String(n).padStart(10,'0')+' 00000 n \n');
 write('trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+xref+'\n%%EOF\n');return concat(chunks);
}
function paper(o,kind,offer=false,preview=null){
 const pages=[],canvas=document.createElement('canvas');canvas.width=1488;canvas.height=2105;
 const c=canvas.getContext('2d',{alpha:false});c.scale(canvas.width/595.276,canvas.height/841.89);
 const font=(n,bold)=>c.font=(bold?'bold ':'')+n+'px Arial, sans-serif';
 function txt(x,y,t,n=10,bold=false,align='left',limit=510,color='#181818'){
   font(n,bold);c.fillStyle=color;c.textAlign=align;c.fillText(String(t??''),x,y,Math.max(1,limit));
 }
 function box(x,y,w,h,fill,stroke,dash=[]){
   if(fill){c.fillStyle=fill;c.fillRect(x,y,w,h);}
   if(stroke){c.lineWidth=.8;c.strokeStyle=stroke;c.setLineDash(dash);c.strokeRect(x,y,w,h);c.setLineDash([]);}
 }
 function line(x,y,x2,y2,weight=.6,color='#333'){
   c.lineWidth=weight;c.strokeStyle=color;c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.stroke();
 }
 function wrap(v,w,n=10){
   font(n);const lines=[];let part='';
   for(const word of String(v||'').split(/\s+/)){
     if(part&&c.measureText(part+' '+word).width>w){lines.push(part);part='';}
     for(const ch of (part?' ':'')+word){
       if(c.measureText(part+ch).width>w){lines.push(part);part='';}part+=ch;
     }
   }return [...lines,part];
 }
 const finish=async()=>{
   line(43,785,552,785,.55,'#777');txt(43,803,'FREIRAUM   /   '+kind+'   ·   Stand '+o.revision,9,true,'left',345);
   txt(552,803,'Seite '+(pages.length+1),9,false,'right');
   const image=await offerImage(canvas,c);
   pages.push(image);
   if(preview){
     const page=image.filter==='DCTDecode'?new Blob([image.data],{type:'image/jpeg'}):
       await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     preview.push(page);
   }
 };
 function start(sub=''){
   box(0,0,596,843,'white');
   if(offer){
     box(43,35,509,83,'#161616');box(545,35,7,83,'#e5e438');
     c.drawImage(document.querySelector('.brandlogo'),54,46,65,60);
     txt(130,75,'F R E I R A U M',18,true,'left',225,'#fff');txt(131,93,'Camping & Raumausstattung',10,false,'left',200,'#e5e438');
     txt(527,79,o.valuation.total==null?'ANGEBOT  /  ENTWURF':'ANGEBOT',12,true,'right',160,'white');
   }else{
     txt(43,51,'FREIRAUM',16,true);txt(43,66,'Camping & Raumausstattung',9);
     txt(552,50,'WERKSTATT',10,true,'right');txt(552,66,'ZUSCHNITTPLAN',9,false,'right');
     line(43,80,552,80,1);txt(43,110,kind,18,true);txt(552,110,sub,10,true,'right',280);
     line(43,122,552,122);txt(43,140,kind==='Plattenzuschnitt'?'Kommission':'Kunde',9);txt(290,140,'Angebot / Projekt',9);
     txt(43,156,kind==='Plattenzuschnitt'?([o.customer.company,o.customer.last_name].filter(Boolean).join(' · ')||o.customer.name):o.customer.name,11,true,'left',236);txt(290,156,(o.quote_no||'ohne Nr.')+' · '+o.title,11,true,'left',262);
     line(43,168,552,168);
   }
 }
 return {c,txt,box,line,wrap,start,finish,done(){const data=pdfImages(pages);canvas.width=canvas.height=1;return data;}};
}
function offerWording(o,c){
 const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
 const first=clean(c.first_name),last=clean(c.last_name),project=clean(o.title);
 must(project,'Bitte die Projektbezeichnung ergänzen.');
 must(typeof c.formal==='boolean','Bitte im Kundenstamm „Formal“ ausdrücklich festlegen.');
 must(c.formal||first,'Für die persönliche Anrede bitte den Vornamen im Kundenstamm ergänzen.');
 const name=[first,last].filter(Boolean).join(' ');
 must(name||clean(c.company),'Bitte im Kundenstamm Nachname oder Firma ergänzen.');
 const greeting=c.formal?(name?'Guten Tag '+name+',':'Sehr geehrte Damen und Herren,'):'Hallo '+first+',';
 const intro=c.formal?'vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen die Arbeiten für Ihr Projekt „'+project+'“ wie folgt an.':
   'vielen Dank für Deine Anfrage. Gerne bieten wir Dir die Arbeiten für Dein Projekt „'+project+'“ wie folgt an.';
 const email=c.formal?'anbei erhalten Sie unser Angebot für Ihr Projekt „'+project+'“.':
   'anbei schicken wir Dir unser Angebot für Dein Projekt „'+project+'“.';
 const questions=c.formal?'Bei Fragen stehen wir Ihnen gerne zur Verfügung.':'Wenn Du Fragen hast, melde Dich gerne bei uns.';
 const closing=c.formal?'Mit freundlichen Grüßen':'Liebe Grüße';
 const team=c.formal?'Ihr Freiraum Team':'euer Freiraum Team';
 return {greeting,intro,email,questions,closing,team};
}
async function offerPDF(o,preview=null){
  must(!Rooms.onlyFloor(o),'Für Bodenbelag gibt es nur ein Raumaufmaß.');
  const words=offerWording(o,o.customer);
 const logo=document.querySelector('.brandlogo');await logo.decode();
 const {start,finish,txt,box,line,wrap,done}=paper(o,'Angebot',true,preview);
 const v=displayTotals(o);let y;
 async function page(first){
   start();const addr=[o.customer.name,...(o.customer.address||'').split(/\n/)].flatMap(x=>wrap(x,239));
   if(first)addr.forEach((x,i)=>txt(44,165+Math.min(14,290/addr.length)*i,x,Math.min(10.5,245/addr.length),i===0,'left',245));
   else txt(43,161,o.customer.name,11,true,'left',245);
   box(301,142,251,25,'#e5e438');txt(310,159,'Angebot '+(o.quote_no||'ohne Nummer'),12,true,'left',233);
   txt(310,185,'Datum',10);txt(386,185,new Date().toLocaleDateString('de-AT'));
   txt(310,204,'Projekt',10);txt(386,204,o.title,10,true,'left',159);
   y=first?Math.max(249,177+Math.min(290,14*addr.length)):224;
   if(first){
     for(const paragraph of [words.greeting,words.intro]){
       for(const part of wrap(paragraph,504,11)){
         if(y>735){await finish();start();y=150;}
         txt(43,y,part,11);y+=15;
       }
       y+=10;
     }
     if(o.rooms?.length){txt(43,y,'Dieses Angebot umfasst ausschließlich die Polsterarbeiten. Bodenbelag ist nicht enthalten.',10,true);y+=23;}
     if(y>648){await finish();start();y=150;}
   }
   box(43,y,509,25,'#e5e438');txt(52,y+17,'Pos.',10,true);txt(99,y+17,'Leistung / Beschreibung',10,true);txt(541,y+17,'Menge',10,true,'right');y+=25;
 }
 await page(true);
 for(const p of o.items){
   const f=p.fabric,description=[p.work,p.label,executionLabel(p)].filter(Boolean).join(' · ');
   const detail=[fmt(p.length,6)+' × '+fmt(p.width,6)+' cm',f.mode==='provided'?'Stoff bereitgestellt':f.name,p.nose?'Polsternase':'',p.backrest?(p.r1?'Formschaum':'Formlehne'):''].filter(Boolean).join(' · ');
   const text=[...wrap(description,350,11).map(t=>[t,true]),...wrap(detail,350,10).map(t=>[t,false])];
   let first=true;
   while(text.length){
     if(y+Math.min(75,18+14*text.length)>750){await finish();await page(false);}
     const part=text.splice(0,Math.max(1,Math.floor((750-y-18)/14)));
     txt(52,y+19,p.seq,10,true);if(first)txt(541,y+19,p.quantity+' Stk.',10,false,'right');first=false;
     part.forEach(([t,b],i)=>txt(99,y+19+14*i,t,b?11:10,b,'left',355));y+=18+14*part.length;line(43,y,552,y,.4,'#bbb');
   }
 }
 if(y>(Number(o.discount)>0?500:546)){await finish();start();txt(43,159,o.customer.name,11,true,'left',248);txt(552,159,'Angebot '+(o.quote_no||'ohne Nummer')+' · '+o.title,11,true,'right',252);y=190;}
 y+=30;txt(43,y,'Gesamtpreis für alle aufgeführten Leistungen',11,true);y+=24;
 const totals=[...(Number(o.discount)>0?[['Gesamt netto vor Rabatt',v.net_before],['Rabatt netto',v.net_discount]]:[]),['Gesamt netto',v.net],['MwSt. (20 %)',v.tax],['Gesamt brutto',v.total]];
 for(const [label,value] of totals){
   const bold=label==='Gesamt brutto';if(bold)line(295,y-14,552,y-14);
   txt(295,y,label,bold?12:10,bold);txt(550,y,moneyText(value),bold?12:10,bold,'right');y+=23;
 }
 if(v.total==null){txt(43,y+5,'Entwurf · Die Kalkulation ist noch offen.',10);y+=18;}
 txt(43,y+9,words.questions,10.5);
 txt(43,y+36,words.closing,10.5);txt(43,y+51,words.team,11,true);
 await finish();return done();
}
