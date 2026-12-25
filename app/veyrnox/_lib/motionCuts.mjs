const round=n=>Math.round(n*1000)/1000;

export function clipRange(project) {
  const duration=project.scenes.length*project.seconds;
  const {from,to}=project.trim || {};
  return Number.isFinite(from) && Number.isFinite(to) && from>=0 && to<=duration && to-from>=.49999
    ? {from:round(from),to:round(to)} : {from:0,to:duration};
}

export function clippedCues(cues,{from,to}) {
  return cues.map(cue=>({
    text:cue.text, start:round(Math.max(0,cue.start-from)), end:round(Math.min(to,cue.end)-from),
  })).filter(cue=>cue.end>cue.start);
}

// Rank complete, adjacent captions by spoken time, lexical variety and
// question/emphasis markers. Selections are editable and never auto-applied.
export function highlights(cues,seconds,query=''){
  const key=query.trim().toLowerCase();
  const candidates=[];
  for(let i=0;i<cues.length;i++){
    const from=Number(cues[i].start);
    let to=from,spoken=0,text='';
    for(const cue of cues.slice(i)){
      if(cue.end-from>seconds || cue.start-to>2)break;
      to=Number(cue.end);
      spoken+=to-cue.start;
      text+=' '+cue.text;
    }
    if(to-from<.5 || !text.toLowerCase().includes(key))continue;
    const words=new Set(text.toLowerCase().trim().split(/\s+/u));
    const rank=spoken+Math.min(words.size,32)*.08+(/[!?！？]/.test(text)?1:0);
    candidates.push({from,to,rank,text:text.trim().slice(0,90)});
  }
  const choices=[];
  for(const item of candidates.sort((a,b)=>b.rank-a.rank)){
    if(choices.every(c=>c.to<=item.from || c.from>=item.to))choices.push(item);
    if(choices.length===3)break;
  }
  return choices;
}
