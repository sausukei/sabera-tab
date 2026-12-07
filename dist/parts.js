// Heuristic voice assignment, not audio source separation. Track a continuous
// upper voice across onset groups; retain every other event as accompaniment.
export function separateParts(notes) {
  const sorted=notes.map((note,index)=>({note,index})).filter(({note})=>Number.isFinite(note.time)&&Number.isFinite(note.midi)).sort((a,b)=>a.note.time-b.note.time);
  const groups=[];
  for(const item of sorted){const last=groups.at(-1);if(last&&item.note.time-last[0].note.time<.04)last.push(item);else groups.push([item]);}
  const melodyIds=new Set();let start=0;
  while(start<groups.length){
    let end=start+1;
    while(end<groups.length&&groups[end][0].note.time-groups[end-1][0].note.time<.8)end++;
    const costs=[],parents=[];
    for(let i=start;i<end;i++){
      const group=groups[i],top=Math.max(...group.map(n=>n.note.midi));
      costs.push([]);parents.push([]);const row=i-start;
      for(let j=0;j<group.length;j++){
        const note=group[j].note,local=(top-note.midi)*.22+(1-(note.confidence??1))*2;
        let best=local,parent=-1;
        if(row){best=Infinity;for(let k=0;k<groups[i-1].length;k++){
          const prior=groups[i-1][k].note;
          const jump=Math.abs(prior.midi-note.midi);
          const value=costs[row-1][k]+local+Math.min(jump,24)*.12;
          if(value<best){best=value;parent=k;}
        }}
        costs[row][j]=best;parents[row][j]=parent;
      }
    }
    let chosen=costs.at(-1).indexOf(Math.min(...costs.at(-1)));
    for(let row=costs.length-1;row>=0;row--){melodyIds.add(groups[start+row][chosen].index);chosen=parents[row][chosen];}
    start=end;
  }
  return {all:notes,melody:sorted.filter(n=>melodyIds.has(n.index)).map(n=>n.note),chords:sorted.filter(n=>!melodyIds.has(n.index)).map(n=>n.note)};
}
