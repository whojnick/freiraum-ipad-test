const check02=(()=>{
const articles=['Teststoff Farn','Teststoff Kies','Teststoff Moos'];
const legacySample = {format:'freiraum-offline-01', version:1, customer:'Musteratelier Farn', offer:'TEST-01', title:'Musterbank im Wintergarten', positions:[]};
const sample = {...legacySample, format:'freiraum-offline-02',version:2,plans:{}};
function validateLegacy(data) {
  function reject(){throw Error('Sicherung oder Aufmaß ungültig. Format, Artikel, Maße und Reihenfolge prüfen.');}
  const keys=(record,names)=>record && Object.keys(record).sort().join('|')===names.sort().join('|');
  if(!keys(data,Object.keys(legacySample)) || Object.keys(legacySample).some(k=>k!=='positions' && data[k]!==legacySample[k]) ||
    !Array.isArray(data.positions) || data.positions.length>1000) reject();
  const ids=new Set();
  data.positions.forEach((p,i)=>{
    if(!keys(p,['id','seq','label','qty','length','width','rotate','article']) ||
      typeof p.id!=='string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(p.id) || ids.has(p.id.toLowerCase()) ||
      p.seq!==i+1 || typeof p.label!=='string' || !p.label.trim() || p.label.length>100 ||
      !Number.isInteger(p.qty) || p.qty<1 || p.qty>999 || typeof p.rotate!=='boolean' || !articles.includes(p.article) ||
      ![p.length,p.width].every(n=>Number.isFinite(n)&&n>0&&n<=10000&&Number(n.toFixed(2))===n)) reject();
    ids.add(p.id.toLowerCase());
  });
}
const cutFields=['plate','foam','extra','roll'];
const limits={plate:[0,100],foam:[0,200],extra:[1,10],roll:[0.1,1000]};
const bahn=p=>JSON.stringify([p.article,p.roll]);
function validate(data){
  const bad=()=>{throw Error('Ungültige Zuschnittdaten. Maße, Format und gespeicherte Wahl prüfen.');};
  if(!data||data.format!==sample.format||data.version!==2||!data.plans||Array.isArray(data.plans)||typeof data.plans!=='object'||!Array.isArray(data.positions))bad();
  const {plans,...base}=data;
  validateLegacy({...base,format:legacySample.format,version:1,positions:data.positions.map(p=>{
    const row={...p};
    for(const k of cutFields){
      const n=row[k],[min,max]=limits[k];
      if(n!==null&&(!Number.isFinite(n)||n<min||n>max||Number(n.toFixed(2))!==n))bad();
      delete row[k];
    }
    return row;
  })});
  const groups=new Set(data.positions.map(bahn));
  for(const [key,p] of Object.entries(plans)){
    if(!groups.has(key)||!p||Object.keys(p).sort().join(',')!=='id,lfm'||
      typeof p.id!=='string'|| !/^[0-9a-f]+-[0-9a-f]+$/.test(p.id)||
      (p.lfm!==null&&(!Number.isFinite(p.lfm)||p.lfm<0.001||p.lfm>1000)))bad();
  }
}
return validate;
})();
