importScripts('./engine.js');
onmessage=e=>{try{postMessage({key:e.data.key,result:Freiraum.solveVariants(e.data.group)});}catch(error){postMessage({key:e.data.key,error:error.message});}};
