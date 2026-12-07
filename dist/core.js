export const TUNING = [64, 59, 55, 50, 45, 40];
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export function buildScore(notes, duration, bpm = 120, offset = 0) {
  bpm = Number.isFinite(bpm) ? clamp(bpm, 40, 240) : 120;
  duration = Number.isFinite(duration) ? clamp(duration, 0, 300) : 0;
  offset = Number.isFinite(offset) ? clamp(offset, 0, Math.max(0, Math.min(30, duration - .1))) : 0;
  const secondsPerBar = 240 / bpm;
  const bars = Array.from({length: Math.max(1, Math.ceil((duration - offset) / secondsPerBar))}, (_, i) => ({number: i + 1, notes: []}));
  const valid=[...notes].filter(n=>Number.isFinite(n.time)&&n.time>=offset&&n.time<duration&&Number.isInteger(n.midi)&&n.midi>=40&&n.midi<=84).sort((a,b)=>a.time-b.time);
  let previousFret=0; const ringing=Array(6).fill(null);
  for(let i=0;i<valid.length;) {
    const onset=valid[i].time,group=[];
    while(i<valid.length&&valid[i].time-onset<.025)group.push(valid[i++]);
    // One guitar has six strings. Prefer confident events if separation leaves
    // extra voices; do not put two pitches on the same string in a chord.
    const ranked=group.sort((a,b)=>(b.confidence??1)-(a.confidence??1));
    const unique=ranked.filter((n,i)=>ranked.findIndex(p=>p.midi===n.midi)===i).slice(0,6).sort((a,b)=>a.midi-b.midi);
    let best=null,bestCost=Infinity;
    function assign(index,chosen,used,cost) {
      if(cost>=bestCost)return;
      if(index===unique.length) {
        const frets=chosen.filter(n=>n.fret>0).map(n=>n.fret);
        const span=frets.length?Math.max(...frets)-Math.min(...frets):0;
        const total=cost+span*span*2;
        if(total<bestCost){bestCost=total;best=chosen.slice();}return;
      }
      const note=unique[index];
      for(let string=0;string<6;string++) {
        const fret=note.midi-TUNING[string];
        if(used.has(string)||fret<0||fret>20)continue;
        const occupied=ringing[string]&&ringing[string].time+ringing[string].duration>onset+.04;
        used.add(string);chosen.push({...note,string,fret});
        assign(index+1,chosen,used,cost+Math.abs(fret-previousFret)*2+fret*.4+(occupied?8:0));
        chosen.pop();used.delete(string);
      }
    }
    // If a detected cluster cannot fit the instrument, remove its weakest note.
    while(unique.length&&!best){assign(0,[],new Set(),0);if(!best){let weakest=0;for(let j=1;j<unique.length;j++)if((unique[j].confidence??1)<(unique[weakest].confidence??1))weakest=j;unique.splice(weakest,1);}}
    if(!best)continue;
    for(const note of best) {
      const barIndex=clamp(Math.floor((note.time-offset)/secondsPerBar),0,bars.length-1);
      const position=clamp((note.time-offset)/secondsPerBar-barIndex,0,1);
      const n={...note,position,slot:clamp(Math.round(position*16),0,15),duration:Math.min(Number.isFinite(note.duration)?Math.max(0,note.duration):0,duration-note.time)};
      const prior=ringing[n.string];if(prior&&prior.time+prior.duration>n.time)prior.duration=Math.max(0,n.time-prior.time);
      bars[barIndex].notes.push(n);ringing[n.string]=n;
    }
    const fretted=best.filter(n=>n.fret>0);previousFret=fretted.length?fretted.reduce((sum,n)=>sum+n.fret,0)/fretted.length:0;
  }
  return {bars, bpm, offset, secondsPerBar, duration, pages: Math.ceil(bars.length / 4)};
}
export function pageAt(score, time) {
  if (!Number.isFinite(time)) return 0;
  return clamp(Math.floor((time - score.offset) / (score.secondsPerBar * 4)), 0, score.pages - 1);
}
export function pageRange(score, page) {
  const start = score.offset + clamp(page, 0, score.pages-1) * score.secondsPerBar * 4;
  return {start, end: Math.min(score.duration, start + score.secondsPerBar * 4)};
}
export function detectPitch(samples, sampleRate = 11025, {minEnergy=.00002, threshold=.15} = {}) {
  if (samples.length < 512 || !Number.isFinite(sampleRate) || sampleRate <= 0) return null;
  let energy = 0; for(const x of samples) energy += x*x;
  if (!Number.isFinite(energy) || energy/samples.length < minEnergy) return null;
  const min = Math.max(2, Math.floor(sampleRate/1400)), max = Math.min(samples.length>>1, Math.floor(sampleRate/75));
  if(min>=max) return null;
  const count = samples.length-max, norm = new Float64Array(max+1); let total=0;
  for(let lag=1;lag<=max;lag++) {
    let d=0; for(let i=0;i<count;i++){const diff=samples[i]-samples[i+lag];d+=diff*diff;}
    total+=d;norm[lag]=total>0?d*lag/total:1;
  }
  for(let lag=min;lag<max;lag++) if(norm[lag]<threshold){
    while(lag<max && norm[lag+1]<norm[lag]) lag++;
    const midi=Math.round(69+12*Math.log2(sampleRate/lag/440));
    return midi>=40&&midi<=84?midi:null;
  }
  return null;
}
// Energy onsets complement pitch transitions: repeated plucks need separate events
// even when the fundamental does not change. All processing remains browser-local.
export function transcribe(samples, sampleRate=11025, progress=()=>{}, {mode='detailed', sensitivity='balanced'}={}) {
  if(!Number.isFinite(sampleRate)||sampleRate<=0||samples.length<512){progress(1);return [];}
  const detailed=mode==='detailed',hop=detailed?64:128,frameSize=detailed?512:1024;
  const sensitive=sensitivity==='sensitive',minimum=detailed?(sensitive?.020:.028):.060;
  const envelopeHop=64,envelopeWindow=256,envelope=[];let peak=0;
  for(let i=0;i+envelopeWindow<=samples.length;i+=envelopeHop){
    let sum=0;for(let j=0;j<envelopeWindow;j++)sum+=samples[i+j]*samples[i+j];
    const rms=Math.sqrt(sum/envelopeWindow);envelope.push(rms);peak=Math.max(peak,rms);
  }
  if(!Number.isFinite(peak)||peak<.0001){progress(1);return [];}
  const floor=Math.max(.00008,peak*(sensitive?.005:.015)),attacks=[];
  for(let i=1;i<envelope.length-1;i++){
    const prior=envelope.slice(Math.max(0,i-3),i),baseline=prior.reduce((a,b)=>a+b,0)/prior.length;
    const time=(i*envelopeHop+envelopeWindow/2)/sampleRate;
    if(envelope[i]>floor*2&&envelope[i]>baseline*(sensitive?1.45:1.7)&&envelope[i]>=envelope[i-1]&&time-(attacks.at(-1)??-1)>Math.max(.035,minimum))attacks.push(time);
  }
  const frames=[];
  for(let i=0;i+frameSize<=samples.length;i+=hop){
    const center=(i+frameSize/2)/sampleRate;
    const rms=envelope[clamp(Math.round((i+frameSize/2-envelopeWindow/2)/envelopeHop),0,envelope.length-1)]??0;
    const midi=rms<floor?null:detectPitch(samples.subarray(i,i+frameSize),sampleRate,{minEnergy:floor*floor*.25,threshold:sensitive?.22:.18});
    frames.push({time:center,midi});
    if(i%16384===0)progress(i/samples.length*.92);
  }
  // A three-frame vote rejects isolated pitch glitches without averaging pitches.
  const stable=frames.map((f,i)=>{const a=frames[i-1]?.midi,b=f.midi,c=frames[i+1]?.midi;return a!==undefined&&a===c?a:b;});
  const runs=[];let first=0;
  for(let i=1;i<=frames.length;i++)if(i===frames.length||stable[i]!==stable[first]){
    if(stable[first]!==null){
      const start=Math.max(0,frames[first].time-hop/sampleRate/2),end=Math.min(samples.length/sampleRate,frames[i-1].time+hop/sampleRate/2);
      if(end-start>=minimum)runs.push({time:start,end,midi:stable[first]});
    }
    first=i;
  }
  const notes=[];
  for(const run of runs){
    // Align pitch-window boundaries to a nearby physical attack where available.
    const nearby=attacks.filter(t=>Math.abs(t-run.time)<.040).sort((a,b)=>Math.abs(a-run.time)-Math.abs(b-run.time));
    const start=nearby[0]??run.time;
    const cuts=[start];
    if(detailed)for(const attack of attacks){if(attack-start<Math.max(.040,minimum)||attack>=run.end-minimum)continue;if(attack-cuts.at(-1)>=minimum)cuts.push(attack);}
    cuts.push(run.end);
    for(let i=0;i<cuts.length-1;i++)if(cuts[i+1]-cuts[i]>=minimum)notes.push({time:cuts[i],duration:cuts[i+1]-cuts[i],midi:run.midi});
  }
  progress(1);return notes.sort((a,b)=>a.time-b.time);
}
export function youtubeURL(text) {
  try {
    const u=new URL(text.trim());if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
    const parts=u.pathname.split('/').filter(Boolean);let id=null;
    if(u.hostname==='youtu.be'&&parts.length===1)id=parts[0];
    if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(u.hostname)){
      if(u.pathname==='/watch')id=u.searchParams.get('v');
      else if(parts.length===2&&['shorts','embed','live'].includes(parts[0]))id=parts[1];
    }
    return /^[\w-]{11}$/.test(id??'')?`https://www.youtube.com/watch?v=${id}`:null;
  }catch{return null;}
}
// J. Pierpont, Jingle Bells (1857), public-domain composition.
// New simple C-major chorus arrangement; no third-party recording or modern score.
export const demoTitle='ジングルベル';
export const demoDuration=32;
const christmasMelody=[
 [[64,1],[64,1],[64,2]],[[64,1],[64,1],[64,2]],
 [[64,1],[67,1],[60,1],[62,1]],[[64,4]],
 [[65,1],[65,1],[65,1],[65,1]],[[65,1],[64,1],[64,1],[64,1]],
 [[64,1],[62,1],[62,1],[64,1]],[[62,2],[67,2]],
 [[64,1],[64,1],[64,2]],[[64,1],[64,1],[64,2]],
 [[64,1],[67,1],[60,1],[62,1]],[[64,4]],
 [[65,1],[65,1],[65,1],[65,1]],[[65,1],[64,1],[64,1],[64,1]],
 [[67,1],[67,1],[65,1],[62,1]],[[60,4]]
];
const christmasChords=['C','C','C','C','F','C','G','G','C','C','C','C','F','C','G','C'];
export const demoNotes=christmasMelody.flatMap((bar,i)=>{
 let beat=0;
 const melody=bar.map(([midi,length])=>{const note={midi,time:i*2+beat*.5,duration:length*.5-.04};beat+=length;return note;});
 const pitches={C:[48,52,55],F:[41,48,53],G:[43,50,55]}[christmasChords[i]];
 return [...melody,...pitches.map(midi=>({midi,time:i*2,duration:1.8}))];
}).sort((a,b)=>a.time-b.time||a.midi-b.midi);
export function asciiTab(score, title) {
  const lines=[`SABERA / ${title}`,`${score.bpm} BPM · 4/4 · E A D G B e · capo 0`,`推定TAB / 検出した発音位置を保持（列幅は可変）`, ''];
  for(let page=0;page<score.pages;page++){
    const bars=score.bars.slice(page*4,page*4+4).map(bar=>{
      const columns=Math.max(16,bar.notes.length*2);let previous=-1;
      let onset=-Infinity,column=0;
      const events=bar.notes.map(n=>{if(n.time-onset>=.025){column=Math.max(previous+1,Math.round(n.position*(columns-1)));previous=column;onset=n.time;}return {...n,column};});
      return {...bar,events,columns:Math.max(columns,previous+1)};
    });
    lines.push(bars.map(b=>String(b.number).padEnd(b.columns*3)).join('  '));
    for(let s=0;s<6;s++)lines.push(['e','B','G','D','A','E'][s]+' '+bars.map(bar=>Array.from({length:bar.columns},(_,column)=>{
      const n=bar.events.find(n=>n.string===s&&n.column===column);return n?String(n.fret).padStart(2,'-')+'-':'---';
    }).join('')).join('  '));
    lines.push('');
  }
  return lines.join('\n');
}
