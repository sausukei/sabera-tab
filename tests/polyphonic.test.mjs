import test from 'node:test';
import assert from 'node:assert/strict';
import * as tf from '@tensorflow/tfjs';
import {setWasmPaths} from '@tensorflow/tfjs-backend-wasm';
import fs from 'node:fs';
import {transcribePolyphonic} from '../src/polyphonic.js';
import {buildScore,asciiTab,TUNING} from '../dist/core.js';
test('chord notes occupy separate strings and the same export column',()=>{
 const pitches=[40,47,52,56,59,64],score=buildScore(pitches.map(midi=>({midi,time:.5,duration:1})),2);
 const notes=score.bars[0].notes;assert.equal(notes.length,6);assert.equal(new Set(notes.map(n=>n.string)).size,6);
 for(const n of notes)assert.equal(TUNING[n.string]+n.fret,n.midi);
 const lines=asciiTab(score,'Chord').split('\n').filter(l=>/^[eBGDAE] /.test(l));
 assert.equal(new Set(lines.map(l=>l.search(/\d/))).size,1);
});
test('polyphonic model recognizes overlapping chord and keeps memory bounded',async()=>{
 setWasmPaths(process.cwd()+'/dist/wasm/');await tf.setBackend('wasm');await tf.ready();
 const json=JSON.parse(fs.readFileSync('dist/model/model.json')),bin=fs.readFileSync('dist/model/group1-shard1of1.bin');
 const model=await tf.loadGraphModel(tf.io.fromMemory({modelTopology:json.modelTopology,weightSpecs:json.weightsManifest[0].weights,weightData:bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength)}));
 try {
 const samples=new Float32Array(22050*12),pitches=[48,52,55];
 for(const midi of pitches)for(let i=0;i<22050*1.5;i++){const t=i/22050,f=440*2**((midi-69)/12);samples[Math.round(7.9*22050)+i]+=.15*Math.min(1,t/.01)*Math.exp(-t*2)*(Math.sin(2*Math.PI*f*t)+.4*Math.sin(4*Math.PI*f*t)+.2*Math.sin(6*Math.PI*f*t));}
 const before=tf.memory().numTensors;const result=await transcribePolyphonic(samples,model);
 assert.equal(tf.memory().numTensors,before);
 for(const midi of pitches)assert.ok(result.some(n=>n.midi===midi&&Math.abs(n.time-7.9)<.15),`missing ${midi}: ${JSON.stringify(result)}`);
 for(const midi of pitches)assert.equal(result.filter(n=>n.midi===midi&&n.time>7.7&&n.time<9.5).length,1,'boundary must not duplicate notes');
 assert.deepEqual(await transcribePolyphonic(new Float32Array(22050*2),model),[]);
 }finally{model.dispose();}
});
