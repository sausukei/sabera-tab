import test from 'node:test';
import assert from 'node:assert/strict';
import {separateParts} from '../dist/parts.js';
test('separates a moving upper melody from repeated chord accompaniment without losing events',()=>{
 const melody=[64,65,67,64],notes=melody.flatMap((midi,i)=>[48,52,55,midi].map(p=>({midi:p,time:i*.5,duration:.4})));
 const before=JSON.stringify(notes),parts=separateParts(notes);
 assert.deepEqual(parts.melody.map(n=>n.midi),melody);assert.equal(parts.chords.length,12);
 assert.equal(new Set([...parts.melody,...parts.chords]).size,notes.length);assert.equal(JSON.stringify(notes),before);
});
test('a weak isolated high overtone does not replace a continuous melody',()=>{
 const notes=[0,1,2].flatMap(i=>[48,64,...(i===1?[84]:[])].map(midi=>({midi,time:i*.3,confidence:midi===84?.1:.9})));
 assert.deepEqual(separateParts(notes).melody.map(n=>n.midi),[64,64,64]);
});
test('monophonic input stays in melody and empty input is supported',()=>{
 const notes=[40,44,47].map((midi,time)=>({midi,time,duration:.5}));
 assert.deepEqual(separateParts(notes).melody,notes);assert.deepEqual(separateParts(notes).chords,[]);
 assert.deepEqual(separateParts([]),{all:[],melody:[],chords:[]});
});
test('nearly simultaneous strummed notes are grouped and output is chronological',()=>{
 const notes=[{midi:64,time:.025},{midi:48,time:0},{midi:55,time:.015}];
 const parts=separateParts(notes);assert.equal(parts.melody[0].midi,64);assert.deepEqual(parts.chords.map(n=>n.midi),[48,55]);
});
