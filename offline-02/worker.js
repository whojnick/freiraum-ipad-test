importScripts('./engine.js');
onmessage=({data})=>{try{postMessage(Freiraum.solveVariants(data));}catch(e){postMessage({status:'error',message:e.message});}};
