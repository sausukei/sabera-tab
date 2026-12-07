import {buildScore,pageAt,pageRange,demoNotes,demoTitle,demoDuration,asciiTab,youtubeURL,clamp} from './core.js';
import {separateParts} from './parts.js';
import {SaberaBluetooth} from './bluetooth.js';
const $=id=>document.getElementById(id);
let notes=demoNotes,score=buildScore(notes,demoDuration),title=demoTitle,page=0,position=0;
let importedFile=null,parts=separateParts(notes),part='all';
const partNames={all:'全体',melody:'メロディー',chords:'コード伴奏'};
function visibleNotes(){return parts[part];}
let context,buffer,source,playing=false,startedAt=0,startPosition=0,speed=1,loop=false,loopPage=0;
let tabBrightness=100,boldLines=true,glassBrightness=3;
let busy=false,generation=0,worker=null,cancelAnalysis=null,objectURL=null,raf=0,lastBar=-1,toastTimer;
const svgNS='http://www.w3.org/2000/svg';
const makeSVG=(tag,attrs={})=>{const node=document.createElementNS(svgNS,tag);for(const [k,v]of Object.entries(attrs))node.setAttribute(k,v);return node;};
function svgText(svg,text,x,y,attrs={}){const node=makeSVG('text',{x,y,...attrs});node.textContent=text;svg.append(node);}
function clock(t){return `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;}
function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3500);}
function error(message){$('error').textContent=message??'';$('error').hidden=!message;}
function getContext(){context??=new AudioContext();return context;}
function demoBuffer(){
  const ctx=getContext(),result=ctx.createBuffer(1,Math.ceil(demoDuration*ctx.sampleRate),ctx.sampleRate),samples=result.getChannelData(0);
  for(const note of demoNotes){const hz=440*2**((note.midi-69)/12),start=Math.round(note.time*ctx.sampleRate),length=Math.floor(Math.min(2,note.duration+.1)*ctx.sampleRate);
    for(let i=0;i<length&&start+i<samples.length;i++){const t=i/ctx.sampleRate,attack=Math.min(1,t/.004),decay=Math.exp(-t*4);samples[start+i]+=.15*attack*decay*(Math.sin(2*Math.PI*hz*t)+.35*Math.sin(4*Math.PI*hz*t)+.12*Math.sin(6*Math.PI*hz*t));}}
  return result;
}
function currentTime(){return playing?startPosition+(context.currentTime-startedAt)*speed:position;}
function stopSource(){if(source){source.onended=null;try{source.stop();}catch{}source.disconnect();source=null;}cancelAnimationFrame(raf);}
function pause(){position=clamp(currentTime(),0,score.duration);playing=false;stopSource();renderPlayback();}
function playFrom(time){
  stopSource();position=time;startPosition=time;startedAt=context.currentTime;
  source=context.createBufferSource();source.buffer=buffer;source.playbackRate.value=speed;source.connect(context.destination);source.start(0,time);playing=true;
  source.onended=()=>{if(!playing)return;if(loop){playFrom(pageRange(score,loopPage).start);}else{position=score.duration;playing=false;stopSource();renderPlayback();}};
  renderPlayback();raf=requestAnimationFrame(tick);
}
async function togglePlay(){
  if(busy)return;if(playing){pause();return;}
  try{await getContext().resume();buffer??=demoBuffer();if(position>=score.duration-.02)position=0;if(loop){loopPage=page;const range=pageRange(score,page);if(position<range.start||position>=range.end)position=range.start;}playFrom(position);}catch(e){error('音源を再生できませんでした。ブラウザの音声設定を確認してください。');}
}
function tick(){
  if(!playing)return;position=clamp(currentTime(),0,score.duration);
  if(loop){const range=pageRange(score,loopPage);if(position>=range.end){playFrom(range.start);return;}}
  const next=pageAt(score,position);if(next!==page){page=next;renderScore();}
  renderPlayback();raf=requestAnimationFrame(tick);
}
function renderPlayback(){
  const time=playing?clamp(currentTime(),0,score.duration):position;
  $('seek').max=score.duration;$('seek').value=time;$('current-time').textContent=clock(time);$('total-time').textContent=clock(score.duration);
  $('play').classList.toggle('playing',playing);$('play').setAttribute('aria-label',playing?'一時停止':'再生');$('play').querySelector('span').textContent=playing?'一時停止':'再生する';
  $('play').querySelector('path').setAttribute('d',playing?'M6 5h4v14H6zM14 5h4v14h-4z':'m8 5 11 7-11 7z');
  const bar=Math.floor((time-score.offset)/score.secondsPerBar);
  if(bar!==lastBar){document.querySelectorAll('.bar[data-index]').forEach(n=>n.classList.toggle('active',Number(n.dataset.index)===bar));lastBar=bar;}
  const fraction=((time-score.offset)/score.secondsPerBar)%1;
  document.querySelectorAll('.playhead').forEach(n=>{const active=playing&&Number(n.dataset.index)===bar&&fraction>=0;n.style.display=active?'':'none';if(active){const x=34+fraction*202;n.setAttribute('x1',x);n.setAttribute('x2',x);}});
}
function moveTo(index){pause();page=clamp(index,0,score.pages-1);position=pageRange(score,page).start;renderScore();renderPlayback();}
function renderScore(){
  $('part-count').textContent=`${partNames[part]} · ${visibleNotes().length}音${part==='all'?'':'（推定）'}`;
  $('part-empty').hidden=visibleNotes().length>0;
  const container=$('tab-bars');container.replaceChildren();lastBar=-1;
  for(let index=0;index<4;index++){
    const bar=score.bars[page*4+index],div=document.createElement('div');div.className='bar';
    if(!bar){div.classList.add('empty');div.textContent='—';container.append(div);continue;}
    div.dataset.index=page*4+index;const label=document.createElement('div');label.className='bar-number';label.textContent=String(bar.number).padStart(2,'0');div.append(label);
    const svg=makeSVG('svg',{viewBox:'0 0 250 145',role:'img','aria-label':`${bar.number}小節: `+bar.notes.map(n=>`${n.string+1}弦${n.fret}フレット`).join('、')});
    for(let s=0;s<6;s++){const y=18+s*20;svgText(svg,['e','B','G','D','A','E'][s],4,y+4,{class:'string-label'});svg.append(makeSVG('line',{x1:22,y1:y,x2:246,y2:y}));}
    for(let b=0;b<4;b++)svgText(svg,String(b+1),35+b*54,140,{class:'beat','text-anchor':'middle'});
    for(const n of bar.notes){const x=34+n.position*202,y=18+n.string*20;svg.append(makeSVG('rect',{x:x-(bar.notes.length>8?6:10),y:y-9,width:bar.notes.length>8?12:20,height:18,class:'note-bg'}));svgText(svg,String(n.fret),x,y+5,{'text-anchor':'middle',style:bar.notes.length>8?'font-size:12px':''});}
    svg.append(makeSVG('line',{x1:25,y1:12,x2:25,y2:124,class:'playhead','data-index':page*4+index,style:'display:none'}));div.append(svg);container.append(div);
  }
  $('measure-label').textContent=`${String(page*4+1).padStart(2,'0')} — ${String(Math.min(page*4+4,score.bars.length)).padStart(2,'0')} 小節`;
  $('page-label').textContent=`PAGE ${page+1} / ${score.pages}`;
  $('previous').disabled=busy||page===0;$('next').disabled=busy||page===score.pages-1;
  $('page-dots').replaceChildren();
  const first=Math.max(0,Math.min(page-3,score.pages-7)),last=Math.min(score.pages,first+7);
  for(let p=first;p<last;p++){const button=document.createElement('button');button.className='page-dot'+(p===page?' current':'');button.setAttribute('aria-label',`${p*4+1}小節から表示`);button.setAttribute('aria-current',p===page?'true':'false');button.disabled=busy;button.onclick=()=>moveTo(p);$('page-dots').append(button);}
  renderPlayback();sendGlass();
}
function updateScore(){
  if(busy)return;pause();const bpm=Number($('bpm').value),offset=Number($('offset').value);
  score=buildScore(visibleNotes(),score.duration,bpm,offset);$('bpm').value=score.bpm;$('tempo').value=score.bpm;$('offset').value=score.offset;
  page=0;position=0;renderScore();
}
function setBusy(value){busy=value;$('analysis-status').hidden=!value;$('drop-zone').classList.toggle('busy',value);for(const id of ['play','demo','audio-file','bpm','tempo','offset','seek','speed','export','loop','analysis-mode','analysis-sensitivity','score-part'])$(id).disabled=value;$('reanalyze').disabled=value||!importedFile;$('previous').disabled=value||page===0;$('next').disabled=value||page===score.pages-1;document.querySelectorAll('.page-dot').forEach(n=>n.disabled=value);}
function cancelImport(){generation++;worker?.terminate();worker=null;cancelAnalysis?.();cancelAnalysis=null;if(objectURL){URL.revokeObjectURL(objectURL);objectURL=null;}setBusy(false);}
async function checkDuration(file,id){
  const url=URL.createObjectURL(file);objectURL=url;
  const audio=new Audio();audio.preload='metadata';
  try{return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('音源の長さを確認できません。WAVまたはMP3を試してください。')),15000);
    const done=(fn,value)=>{clearTimeout(timer);audio.onloadedmetadata=null;audio.onerror=null;cancelAnalysis=null;fn(value);};
    audio.onloadedmetadata=()=>done(resolve,audio.duration);audio.onerror=()=>done(reject,new Error('この音声形式はブラウザで読み込めません。'));
    cancelAnalysis=()=>done(reject,new DOMException('Cancelled','AbortError'));audio.src=url;
  });}finally{audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);if(objectURL===url)objectURL=null;}
}
async function importFile(file){
  if(!file)return;cancelImport();pause();error(null);const id=generation;
  if(file.size>60*1024*1024){error('60MB以内の音源を選んでください。');return;}
  if(!file.size){error('このファイルは空です。別の音源を選んでください。');return;}
  setBusy(true);$('analysis-label').textContent='音源を読み込んでいます…';$('analysis-progress').value=0;
  try{
    const duration=await checkDuration(file,id);if(id!==generation)return;
    if(!Number.isFinite(duration)||duration<=0||duration>300)throw new Error('5分以内の音源を選んでください。');
    const data=await file.arrayBuffer();if(id!==generation)return;
    const decoded=await getContext().decodeAudioData(data);if(id!==generation)return;
    if(decoded.duration>300)throw new Error('5分以内の音源を選んでください。');
    const polyphonic=$('analysis-mode').value==='polyphonic',rate=polyphonic?22050:11025;
    const offline=new OfflineAudioContext(1,Math.ceil(decoded.duration*rate),rate),node=offline.createBufferSource();node.buffer=decoded;node.connect(offline.destination);node.start();
    const mono=await offline.startRendering();if(id!==generation)return;
    const samples=mono.getChannelData(0);$('analysis-label').textContent='音の高さと発音位置を解析しています…';
    const detected=await new Promise((resolve,reject)=>{
      worker=new Worker(new URL(polyphonic?'./polyphonic-worker.js':'./analysis-worker.js',import.meta.url),{type:'module'});
      cancelAnalysis=()=>reject(new DOMException('Cancelled','AbortError'));
      worker.onmessage=({data})=>{if(id!==generation)return;if(data.type==='progress'){$('analysis-progress').value=data.value;$('analysis-label').textContent=data.label??`発音を解析中… ${Math.round(data.value*100)}%`;}else if(data.type==='done')resolve(data.notes);else reject(new Error(data.message));};
      worker.onerror=()=>reject(new Error('音源を解析できませんでした。ページを再読み込みしてお試しください。'));
      worker.postMessage({samples,options:{mode:$('analysis-mode').value,sensitivity:$('analysis-sensitivity').value}},[samples.buffer]);
    });
    if(id!==generation)return;
    if(!detected.length)throw new Error('音を検出できませんでした。ギターだけのクリアな録音を試してください。');
    worker.terminate();worker=null;cancelAnalysis=null;buffer=decoded;importedFile=file;notes=detected;parts=separateParts(notes);title=file.name.replace(/\.[^.]+$/,'');
    score=buildScore(visibleNotes(),decoded.duration,Number($('bpm').value),Number($('offset').value));page=0;position=0;
    $('track-title').textContent=title;$('track-detail').textContent=`${score.bars.length}小節 · ${detected.length}音を検出 · 推定TAB`;$('source-tag').textContent=`${detected.length}音を検出 · 端末内で解析`;$('offset').max=Math.max(0,Math.min(30,score.duration-.1));$('offset').value=score.offset;
    setBusy(false);renderScore();toast('TABができました。テンポを合わせて練習しましょう。');
  }catch(e){if(id===generation&&e.name!=='AbortError')error(e.message||'音源を読み込めませんでした。');}
  finally{if(id===generation){worker?.terminate();worker=null;cancelAnalysis=null;setBusy(false);}}
}
function resetDemo(){cancelImport();pause();buffer=null;importedFile=null;$('reanalyze').disabled=true;notes=demoNotes;parts=separateParts(notes);part='all';$('score-part').value=part;title=demoTitle;score=buildScore(notes,demoDuration);page=0;position=0;$('bpm').value=$('tempo').value=120;$('offset').value=0;$('offset').max=30;$('track-title').textContent=title;$('track-detail').textContent='16小節 · デモ音源付き';$('source-tag').textContent='ジングルベル · 自作アレンジ・合成音';error(null);renderScore();}
$('play').onclick=togglePlay;$('previous').onclick=()=>moveTo(page-1);$('next').onclick=()=>moveTo(page+1);
$('loop').onclick=()=>{const wasPlaying=playing;pause();loop=!loop;loopPage=page;$('loop').setAttribute('aria-pressed',String(loop));if(wasPlaying)togglePlay();};
$('speed').onchange=()=>{const wasPlaying=playing;pause();speed=Number($('speed').value);if(wasPlaying)togglePlay();};
$('seek').oninput=()=>{const requested=Number($('seek').value);pause();position=requested;page=pageAt(score,position);renderScore();};
$('bpm').onchange=updateScore;$('tempo').oninput=()=>{$('bpm').value=$('tempo').value;};$('tempo').onchange=updateScore;$('offset').onchange=updateScore;
$('reanalyze').onclick=()=>importFile(importedFile);
$('audio-file').onchange=()=>{importFile($('audio-file').files[0]);$('audio-file').value='';};
$('cancel').onclick=()=>{cancelImport();toast('解析を中止しました。');};$('demo').onclick=resetDemo;
for(const event of ['dragenter','dragover'])$('drop-zone').addEventListener(event,e=>{e.preventDefault();if(!busy)$('drop-zone').classList.add('dragover');});
for(const event of ['dragleave','drop'])$('drop-zone').addEventListener(event,e=>{e.preventDefault();$('drop-zone').classList.remove('dragover');if(event==='drop'&&!busy)importFile(e.dataTransfer.files[0]);});
$('score-part').onchange=()=>{if(busy)return;pause();part=$('score-part').value;score=buildScore(visibleNotes(),score.duration,score.bpm,score.offset);renderScore();};
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([asciiTab(score,`${title} / ${partNames[part]}${part==='all'?'':'（推定）'}`)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`sabera-${part}-tab.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('TABを保存しました。公開時は音源・楽曲の許可も確認してください。');};
const panelTabs=Array.from(document.querySelectorAll('[data-panel]'));
function showPanel(name){
  for(const tab of panelTabs){const selected=tab.dataset.panel===name;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;document.getElementById(tab.getAttribute('aria-controls')).hidden=!selected;}
}
for(const [index,tab] of panelTabs.entries()){
  tab.onclick=()=>showPanel(tab.dataset.panel);
  tab.onkeydown=e=>{let next;if(e.key==='ArrowRight')next=(index+1)%panelTabs.length;else if(e.key==='ArrowLeft')next=(index+panelTabs.length-1)%panelTabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=panelTabs.length-1;else return;e.preventDefault();showPanel(panelTabs[next].dataset.panel);panelTabs[next].focus();};
}
$('focus').onclick=()=>{const active=document.body.classList.toggle('focus-mode');$('focus').textContent=active?'通常表示に戻す':'集中表示';};
$('youtube-form').onsubmit=e=>{e.preventDefault();const url=youtubeURL($('youtube').value);$('youtube-error').hidden=!!url;if(!url){$('youtube-error').textContent='YouTubeの動画URLを入力してください。';return;}pause();window.open(url,'_blank','noopener,noreferrer');};
for(const id of ['guide','rights','reference-dialog']){$(id+'-open').onclick=()=>$(id).showModal();$(id).querySelector('[data-close]').onclick=()=>$(id).close();$(id).addEventListener('click',e=>{if(e.target===$(id)){const r=$(id).getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$(id).close();}});}
document.addEventListener('keydown',e=>{if(busy||e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,select,textarea,button,a,summary,dialog'))return;if(e.code==='Space'){e.preventDefault();togglePlay();}if(e.code==='ArrowLeft'){e.preventDefault();moveTo(page-1);}if(e.code==='ArrowRight'){e.preventDefault();moveTo(page+1);}});
const glass=new SaberaBluetooth({onState(state,message){$('glass-status').textContent=message;$('glass-status').classList.toggle('error',state==='error');$('glass-connect').textContent=state==='connecting'?'選択・接続中…':glass.connected?'切断':'SABERAを接続';$('glass-connect').disabled=state==='connecting';$('glass-send').disabled=!glass.connected||['sending','setting'].includes(state);},onGesture(key){if(busy)return;if(key===1||key===0x13)moveTo(page+1);else if(key===0x14)moveTo(page-1);}});
$('glass-connect').onclick=async()=>{if(glass.connected){glass.disconnect();return;}try{await glass.connect();glass.setBrightness(glassBrightness);sendGlass();}catch(e){$('glass-status').textContent=e.name==='NotFoundError'?'機器の選択をキャンセルしました。':e.message;$('glass-status').classList.toggle('error',e.name!=='NotFoundError');}};
$('glass-send').onclick=()=>{glass.setBrightness(glassBrightness);sendGlass();};
function saveDisplay(){try{localStorage.setItem('sabera.display',JSON.stringify({tabBrightness,boldLines,glassBrightness}));}catch{}}
function applyDisplay(){
  document.body.classList.toggle('bold-tab',boldLines);
  document.documentElement.style.setProperty('--tab-brightness',String(tabBrightness/100));
  $('bold-lines').checked=boldLines;$('tab-brightness').value=tabBrightness;$('tab-brightness-value').textContent=tabBrightness+'%';
  $('glass-brightness').value=glassBrightness;$('glass-brightness-value').textContent=glassBrightness+' / 5';
}
try{const saved=JSON.parse(localStorage.getItem('sabera.display')||'null');if(saved){if(Number.isFinite(saved.tabBrightness))tabBrightness=clamp(saved.tabBrightness,40,100);if(typeof saved.boldLines==='boolean')boldLines=saved.boldLines;if(Number.isInteger(saved.glassBrightness))glassBrightness=clamp(saved.glassBrightness,1,5);}}catch{}
applyDisplay();
$('bold-lines').onchange=()=>{boldLines=$('bold-lines').checked;applyDisplay();saveDisplay();sendGlass();};
$('tab-brightness').oninput=()=>{tabBrightness=Number($('tab-brightness').value);applyDisplay();};
$('tab-brightness').onchange=()=>{saveDisplay();sendGlass();};
$('glass-brightness').oninput=()=>{glassBrightness=Number($('glass-brightness').value);applyDisplay();};
$('glass-brightness').onchange=()=>{saveDisplay();if(glass.connected)glass.setBrightness(glassBrightness);else toast('明るさを保存しました。SABERA接続時に適用します。');};
function sendGlass(){
  if(!glass.connected)return;
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=300;const ctx=canvas.getContext('2d');
  ctx.fillStyle='black';ctx.fillRect(0,0,512,300);ctx.fillStyle='white';ctx.font='18px sans-serif';ctx.fillText(`${title} / ${partNames[part]}`,4,20,504);ctx.font='12px monospace';ctx.fillText(`${score.bpm} BPM / ${page*4+1}–${Math.min(page*4+4,score.bars.length)} / E A D G B e`,4,40);
  for(let i=0;i<4;i++){const bar=score.bars[page*4+i];if(!bar)continue;const x=(i%2)*256+4,y=Math.floor(i/2)*123+55;ctx.fillStyle='white';ctx.font='12px monospace';ctx.fillText(String(bar.number).padStart(2,'0'),x,y+10);ctx.strokeStyle=boldLines?'#fff':'#c0c0c0';ctx.lineWidth=boldLines?1.5:1;ctx.beginPath();for(let s=0;s<6;s++){const row=y+27+s*16;ctx.moveTo(x+24,row);ctx.lineTo(x+244,row);ctx.fillText(['e','B','G','D','A','E'][s],x,row+4);}ctx.stroke();ctx.font=bar.notes.length>8?'bold 12px monospace':boldLines?'bold 17px monospace':'15px monospace';ctx.textAlign='center';for(const n of bar.notes){const nx=x+34+n.position*202,ny=y+27+n.string*16;ctx.fillStyle='black';ctx.fillRect(nx-(bar.notes.length>8?6:10),ny-9,bar.notes.length>8?12:20,18);ctx.fillStyle='white';ctx.fillText(String(n.fret),nx,ny+5);}ctx.textAlign='left';}
  const rgba=ctx.getImageData(0,0,512,300).data,gray=new Uint8Array(512*300);for(let i=0;i<gray.length;i++)gray[i]=Math.round(rgba[i*4]*tabBrightness/100);glass.queue(gray,512,300);
}
window.addEventListener('pagehide',()=>{pause();cancelImport();glass.disconnect();});
renderScore();renderPlayback();
