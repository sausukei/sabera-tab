import {transcribe} from './core.js';
self.onmessage=({data})=>{
  try{const notes=transcribe(data.samples,11025,value=>self.postMessage({type:'progress',value}),data.options);self.postMessage({type:'done',notes});}
  catch(error){self.postMessage({type:'error',message:error.message});}
};
