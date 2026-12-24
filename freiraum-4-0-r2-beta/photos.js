'use strict';
// Store one compressed copy per import outside order revisions. The order UUID
// survives edits, recycling and recovery on both storage backends.
const jpegPrefix='data:image/jpeg;base64,';
function validatePhotos(state){
  if(!Object.hasOwn(state,'photos'))return;
  must(Array.isArray(state.photos),'Fotoliste fehlt oder ist beschädigt.');
  const ids=new Set(),orders=new Set(state.orders.map(o=>o.id));
  for(const p of state.photos){
    must(p&&validId(p.id)&&!ids.has(p.id)&&orders.has(p.order_id)&&validTime(p.created),
      'Foto nicht eindeutig einem Angebot zugeordnet.');
    must([p.width,p.height].every(n=>Number.isInteger(n)&&n>0&&n<=1600)&&
      typeof p.jpeg==='string'&&p.jpeg.startsWith(jpegPrefix+'/9j/')&&
      /^[a-f0-9]{64}$/.test(p.sha256),'Ungültige Fotodaten.');
    if('room_id' in p)must(validId(p.room_id)&&state.orders.find(o=>o.id===p.order_id)?.rooms?.some(r=>r.id===p.room_id),'Raumfoto ohne zugehörigen Raum.');
    if('position_id' in p)must(!('room_id' in p)&&validId(p.position_id)&&state.orders.find(o=>o.id===p.order_id)?.items.some(i=>i.id===p.position_id),'Foto ohne eindeutige Polsterposition.');
    ids.add(p.id);
  }
}
async function verifyPhotos(state){
  for(const p of state.photos||[]){
    must(await digest(p.jpeg)===p.sha256,'Prüfsumme eines Fotos stimmt nicht.');
    const img=await loadPhoto(p.jpeg);
    must(img.naturalWidth===p.width&&img.naturalHeight===p.height,'Abmessungen eines Fotos stimmen nicht.');
    img.removeAttribute('src');
  }
}
function loadPhoto(url){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(Error('Bild nicht lesbar. Bitte ein Foto als JPEG oder PNG auswählen.'));
    image.src=url;
  });
}
async function convertPhoto(file,orderId){
  must(file.size>0&&(/^(?:image\/(?:jpeg|jpg|png|webp|heic|heif|avif))$/i.test(file.type)||
    (!file.type&&/\.(?:jpe?g|png|webp|heic|heif|avif)$/i.test(file.name))),
    'Keine unterstützte Bilddatei. Bitte ein JPEG oder PNG wählen.');
  const url=URL.createObjectURL(file);
  const canvas=document.createElement('canvas');
  try{
    const img=await loadPhoto(url);
    const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d',{alpha:false});
    must(ctx,'Nicht genug Speicher zum Verkleinern. Bitte weniger Fotos auswählen.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    // Re-encode pixels only. Never persist the filename, EXIF/GPS or original bytes.
    const jpeg=canvas.toDataURL('image/jpeg',0.84);
    must(jpeg.startsWith(jpegPrefix),'Das Foto konnte nicht verarbeitet werden.');
    return {id:uuid(),order_id:orderId,created:iso(),width:canvas.width,height:canvas.height,jpeg,sha256:await digest(jpeg)};
  }finally{
    URL.revokeObjectURL(url);
    canvas.width=canvas.height=1;
  }
}
function showPhotos(photos,room,position){
  const grid=$('photoGrid');
  grid.replaceChildren();
  if(!photos.length)grid.textContent=position?'Noch keine Fotos bei dieser Position.':room?'Noch keine Fotos in diesem Raum.':'Noch keine Fotos in diesem Angebot.';
  photos.forEach((p,i)=>{
    const figure=document.createElement('figure'),img=new Image(),caption=document.createElement('figcaption');
    img.alt='Foto '+(i+1);img.loading='lazy';img.src=p.jpeg;
    caption.textContent=img.alt+' · '+p.width+' × '+p.height+' px';
    const del=document.createElement('button');del.type='button';
    del.dataset.photo=p.id;del.textContent='Foto löschen';del.setAttribute('aria-label',img.alt+' löschen');
    figure.append(img,caption,del);grid.append(figure);
  });
}
async function openPhotos(room=null,position=null){
  must((room||position||!desktop)&&S.order?.id,'Zuerst das Angebot auf dem Tablet speichern.');
  const id=S.order.id,dialog=$('photoDialog');
  const belongs=p=>p.order_id===id&&p.room_id===room?.id&&p.position_id===position?.id;
  const state=await transact(),existing=(state.photos||[]).filter(belongs);
  requireOpenOrder(state,id);
  validatePhotos(state);
  dialog.innerHTML=`<div class="dialoghead"><h2 id="photoTitle">${position?'Positionsfotos':room?'Raumfotos':'Fotos'} · ${esc(position?'P'+position.seq:room?room.name:S.order.title)}</h2>
    <button id="photoClose" type="button">Schließen</button></div><div class="dialogbody">
    <p>Die ausgewählten Bilder werden sofort als lokale Kopien ${position?'bei der Position':room?'beim Raum':'beim Angebot'} gespeichert. Eine Sicherung enthält auch die Fotos.</p>
    <div class="actions"><button type="button" class="primary" id="photoAdd">Fotos auswählen</button>
    <button type="button" id="photoTake">Kamera</button></div>
    <input type="file" hidden accept="image/*" id="photoFiles" multiple>
    <input type="file" hidden accept="image/*" capture="environment" id="cameraFile">
    <p id="photoMessage" role="status">Die Kamera ist von Gerät und Freigabe abhängig.</p>
    <div id="photoGrid"></div></div>`;
  showPhotos(existing,room,position);
  if(desktop)$('photoTake').hidden=true;
  dialog.showModal();
  $('photoClose').onclick=()=>dialog.close();
  $('photoAdd').onclick=()=>$('photoFiles').click();
  $('photoTake').onclick=()=>$('cameraFile').click();
  let saving=false;
  $('photoGrid').onclick=async e=>{
    const selected=existing.find(p=>p.id===e.target.dataset.photo);
    if(!selected||saving||!confirm('Dieses Foto löschen?'))return;
    saving=S.busy=dialog.inert=true;
    const message=$('photoMessage');
    try{
      const saved=await transact(current=>{
        requireOpenOrder(current,id);
        requireCurrent((current.photos||[]).filter(belongs),JSON.stringify(existing));
        const i=current.photos.findIndex(p=>belongs(p)&&p.id===selected.id&&p.sha256===selected.sha256);
        must(i>=0,conflictText);
        current.photos.splice(i,1);validatePhotos(current);
        return current.photos.filter(belongs);
      });
      existing.splice(0,existing.length,...saved);showPhotos(saved,room,position);
      message.className='';message.textContent='Foto gelöscht.';
    }catch(error){message.className='notice error';message.textContent=error.message;}
    finally{saving=S.busy=dialog.inert=false;}
  };
  dialog.oncancel=e=>{if(saving)e.preventDefault();};
  dialog.onclose=()=>{dialog.replaceChildren();};
  $('photoFiles').onchange=$('cameraFile').onchange=async event=>{
    const files=Array.from(event.target.files);
    if(saving||!files.length)return;
    saving=true;S.busy=true;dialog.dataset.unsaved='true';
    const message=$('photoMessage'),buttons=dialog.querySelectorAll('button');
    for(const button of buttons)button.disabled=true;
    try{
      const batch=[];
      for(const file of files){
        message.textContent=`Foto ${batch.length+1} von ${files.length} wird vorbereitet …`;
        const photo=await convertPhoto(file,id);
        if(position)photo.position_id=position.id;
        if(room)photo.room_id=room.id;
        batch.push(photo);
      }
      await verifyPhotos({photos:batch});
      const saved=await transact(current=>{
        requireOpenOrder(current,id);
        requireCurrent((current.photos||[]).filter(belongs),JSON.stringify(existing));
        must(current.orders.some(o=>o.id===id&&o.revision===S.order.revision&&o.created===S.order.created)&&
          !current.trash.some(item=>item.id===id),'Angebot geändert. Bitte neu öffnen.');
        (current.photos??=[]).push(...batch);
        validatePhotos(current);
        return current.photos.filter(belongs);
      });
      existing.splice(0,existing.length,...saved);
      showPhotos(saved,room,position);
      message.className='';
      message.textContent=`Lokal gespeichert · ${saved.length} Foto${saved.length===1?'':'s'} ${position?'bei dieser Position':room?'in diesem Raum':'in diesem Angebot'}.`;
    }catch(error){
      message.className='notice error';
      message.textContent='Auswahl nicht gespeichert. '+(error.name==='QuotaExceededError'?'Lokaler Speicher ist voll.':error.message);
    }finally{
      event.target.value='';saving=false;S.busy=false;delete dialog.dataset.unsaved;
      for(const button of buttons)button.disabled=false;
    }
  };
}
