import * as tf from '@tensorflow/tfjs';
import {setWasmPaths} from '@tensorflow/tfjs-backend-wasm';
import {transcribePolyphonic} from './polyphonic.js';

self.onmessage=async({data})=>{
  let model;
  try {
    self.postMessage({type:'progress',value:0,label:'和音解析モデルを読み込んでいます…'});
    setWasmPaths(new URL('./wasm/',self.location.href).href);
    await tf.setBackend('wasm');await tf.ready();
    model=await tf.loadGraphModel(new URL('./model/model.json',self.location.href).href);
    const notes=await transcribePolyphonic(data.samples,model,value=>self.postMessage({type:'progress',value}),data.options.sensitivity);
    self.postMessage({type:'done',notes});
  } catch(error) {
    self.postMessage({type:'error',message:`和音解析に失敗しました。再読み込みして再試行するか、単音モードを選んでください。(${error.message})`});
  } finally {model?.dispose();}
};
