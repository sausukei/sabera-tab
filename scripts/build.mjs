import {build} from 'esbuild';
import {cp,mkdir} from 'node:fs/promises';
await build({entryPoints:['src/polyphonic-worker.js'],outfile:'dist/polyphonic-worker.js',bundle:true,format:'esm',minify:true,legalComments:'eof'});
await mkdir('dist/model',{recursive:true});await mkdir('dist/wasm',{recursive:true});
await cp('node_modules/@spotify/basic-pitch/model','dist/model',{recursive:true});
await cp('node_modules/@spotify/basic-pitch/LICENSE','dist/model/LICENSE.txt');
for(const name of ['tfjs-backend-wasm.wasm','tfjs-backend-wasm-simd.wasm','tfjs-backend-wasm-threaded-simd.wasm'])await cp(`node_modules/@tensorflow/tfjs-backend-wasm/dist/${name}`,`dist/wasm/${name}`);
