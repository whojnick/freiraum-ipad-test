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
function showPhotos(photos){
  const grid=$('photoGrid');
  grid.replaceChildren();
  if(!photos.length)grid.textContent='Noch keine Fotos in diesem Angebot.';
  photos.forEach((p,i)=>{
    const figure=document.createElement('figure'),img=new Image(),caption=document.createElement('figcaption');
    img.alt='Foto '+(i+1);img.loading='lazy';img.src=p.jpeg;
    caption.textContent=img.alt+' · '+p.width+' × '+p.height+' px';
    figure.append(img,caption);grid.append(figure);
  });
}
async function openPhotos(){
  must(!desktop&&S.order?.id,'Zuerst das Angebot auf dem Tablet speichern.');
  const id=S.order.id,dialog=$('photoDialog');
  const state=await transact(),existing=(state.photos||[]).filter(p=>p.order_id===id);
  validatePhotos(state);
  dialog.innerHTML=`<div class="dialoghead"><h2 id="photoTitle">Fotos · ${esc(S.order.title)}</h2>
    <button id="photoClose" type="button">Schließen</button></div><div class="dialogbody">
    <p>Die ausgewählten Bilder werden sofort als lokale Kopien beim Angebot gespeichert. Eine Sicherung enthält auch die Fotos.</p>
    <div class="actions"><button type="button" class="primary" id="photoAdd">Fotos auswählen</button>
    <button type="button" id="photoTake">Kamera</button></div>
    <input type="file" hidden accept="image/*" id="photoFiles" multiple>
    <input type="file" hidden accept="image/*" capture="environment" id="cameraFile">
    <p id="photoMessage" role="status">Die Kamera ist von Gerät und Freigabe abhängig.</p>
    <div id="photoGrid"></div></div>`;
  showPhotos(existing);
  dialog.showModal();
  $('photoClose').onclick=()=>dialog.close();
  $('photoAdd').onclick=()=>$('photoFiles').click();
  $('photoTake').onclick=()=>$('cameraFile').click();
  let saving=false;
  dialog.oncancel=e=>{if(saving)e.preventDefault();};
  dialog.onclose=()=>{dialog.replaceChildren();};
  $('photoFiles').onchange=$('cameraFile').onchange=async event=>{
    const files=Array.from(event.target.files);event.target.value='';
    if(saving||!files.length)return;
    saving=true;S.busy=true;dialog.dataset.unsaved='true';
    const message=$('photoMessage'),buttons=dialog.querySelectorAll('button');
    for(const button of buttons)button.disabled=true;
    try{
      const batch=[];
      for(const file of files){
        message.textContent=`Foto ${batch.length+1} von ${files.length} wird vorbereitet …`;
        batch.push(await convertPhoto(file,id));
      }
      await verifyPhotos({photos:batch});
      const saved=await transact(current=>{
        must(current.orders.some(o=>o.id===id&&o.revision===S.order.revision&&o.created===S.order.created)&&
          !current.trash.some(item=>item.id===id),'Angebot geändert. Bitte neu öffnen.');
        (current.photos??=[]).push(...batch);
        validatePhotos(current);
        return current.photos.filter(p=>p.order_id===id);
      });
      showPhotos(saved);
      message.className='';
      message.textContent=`Lokal gespeichert · ${saved.length} Foto${saved.length===1?'':'s'} in diesem Angebot.`;
    }catch(error){
      message.className='notice error';
      message.textContent='Auswahl nicht gespeichert. '+(error.name==='QuotaExceededError'?'Lokaler Speicher ist voll.':error.message);
    }finally{
      saving=false;S.busy=false;delete dialog.dataset.unsaved;
      for(const button of buttons)button.disabled=false;
    }
  };
}
