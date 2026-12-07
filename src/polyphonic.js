import * as tf from '@tensorflow/tfjs';
import {outputToNotesPoly} from '@spotify/basic-pitch';

export const RATE = 22050;
const WINDOW = 43844, OVERLAP = 7680, HOP = WINDOW - OVERLAP;

// Process one overlapping window at a time. Tensor lifetimes are bounded even
// for five-minute recordings; audio and model inference stay on this device.
export async function transcribePolyphonic(samples, model, progress=()=>{}, sensitivity='balanced') {
  const frames=[], onsets=[], times=[];
  const duration=samples.length/RATE;
  for(let start=0; start<samples.length; start+=HOP) {
    const audio=new Float32Array(WINDOW);
    const from=start-OVERLAP/2;
    const left=Math.max(0,from),right=Math.min(samples.length,from+WINDOW);
    audio.set(samples.subarray(left,right),left-from);
    const tensors=tf.tidy(()=>{
      const input=tf.tensor3d(audio,[1,WINDOW,1]);
      return model.execute(input,['Identity_1','Identity_2']).map(t=>
        t.slice([0,15,0],[1,t.shape[1]-30,-1]).squeeze([0]));
    });
    try {
      const [f,o]=await Promise.all(tensors.map(t=>t.array()));
      for(let i=0;i<f.length;i++) {
        const time=(start+i*256)/RATE;
        if(time>=duration)break;
        frames.push(f[i]);onsets.push(o[i]);times.push(time);
      }
    } finally {tf.dispose(tensors);}
    progress(Math.min(1,(start+HOP)/samples.length)*.95);
  }
  if(!frames.length)return [];
  const sensitive=sensitivity==='sensitive';
  // The upper bound is exclusive; cover standard guitar E2 through C6.
  // Decode bounded overlapping regions: the residual-note search in Basic
  // Pitch is quadratic on whole songs. Keep only onsets in each central region.
  const notes=[],block=688,padding=344;
  for(let first=0;first<frames.length;first+=block) {
    const left=Math.max(0,first-padding),end=Math.min(frames.length,first+block+padding);
    const f=frames.slice(left,end).map(row=>row.slice()),o=onsets.slice(left,end).map(row=>row.slice());
    const events=outputToNotesPoly(f,o,sensitive?.3:.5,sensitive?.2:.3,sensitive?5:7,true,1108.731,82.4069,true,5);
    for(const n of events) {
      const start=n.startFrame+left;
      if(start<first||start>=first+block)continue;
      const note={time:times[start],duration:(times[start+n.durationFrames]??duration)-times[start],midi:n.pitchMidi,confidence:n.amplitude};
      if(Number.isFinite(note.time)&&note.duration>=.045&&note.midi>=40&&note.midi<=84)notes.push(note);
    }
    progress(.95+.05*Math.min(1,(first+block)/frames.length));
  }
  notes.sort((a,b)=>a.time-b.time||a.midi-b.midi);
  progress(1);return notes;
}
