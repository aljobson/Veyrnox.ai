import { addSequenceTrack, addSequenceClip } from './editorSequence.mjs';

// File names and transcript text are private project data. Match them on device.
const filler=new Set('and the this that for with from have are when was your our you they into then about how here there can photo video image clip footage final edit img mov mp4 webm jpg png jpeg'.split(' '));
function topics(text) {
  const normalized=text.normalize('NFKC').toLowerCase();
  const words=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(normalized) && typeof Intl.Segmenter==='function'
    ? Array.from(new Intl.Segmenter(undefined,{granularity:'word'}).segment(normalized),part=>part.segment)
    : normalized.match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  return [...new Set(words.filter(word=>(word.length>=3 || (word.length===2 && /[\p{Script=Han}\p{Script=Hangul}]/u.test(word))) && /\p{L}/u.test(word) && !filler.has(word)))];
}
export function suggestCutaways(tl,trackId,available) {
  if(tl.video.length>=40 || tl.tracks.length>=16 || tl.tracks.some(t=>t.solo))return [];
  const visible=new Set(tl.tracks.filter(lane=>!lane.hidden).map(lane=>lane.id));
  const cues=tl.text.filter(c=>c.caption && visible.has(c.trackId) && (trackId==='all'||c.trackId===trackId));
  const media=Object.values(tl.media).filter(m=>['video','image'].includes(m.kind) && available.has(m.id))
    .map(m=>({m,words:topics(m.name.replace(/\.[^.]+$/,''))}));
  const matches=[];
  for(const cue of cues){
    const words=new Set(topics(cue.text));
    const clips=tl.video.filter(c=>visible.has(c.trackId) && c.start<=cue.start && c.start+c.len>cue.start);
    // Do not mask an existing overlay, fill gaps, or change the base duration.
    if(clips.length!==1 || !available.has(clips[0].mediaId))continue;
    const base=clips[0];
    const next=tl.video.filter(c=>visible.has(c.trackId)&&c.start>cue.start).map(c=>c.start);
    let best;
    for(const {m,words:tags} of media){
      if(m.id===base.mediaId)continue;
      const score=tags.filter(word=>words.has(word)).length;
      if(!score || score<=(best?.score||0))continue;
      const duration=Math.min(cue.len,tl.fps*4,m.kind==='image'?Infinity:m.frames,
        Math.min(base.start+base.len,...next)-cue.start);
      if(duration<tl.fps/2)continue;
      best={score,mediaId:m.id,captionId:cue.id,start:cue.start,len:duration};
    }
    if(best)matches.push(best);
  }
  const result=[];
  for(const m of matches.sort((a,b)=>b.score-a.score || a.start-b.start)){
    if(result.length>=Math.min(8,40-tl.video.length))break;
    if(result.some(x=>x.mediaId===m.mediaId || (x.start<m.start+m.len && x.start+x.len>m.start)))continue;
    result.push(m);
  }
  return result.sort((a,b)=>a.start-b.start);
}

export function insertCutaways(tl,choices) {
  if(!choices.length)return tl;
  let next=addSequenceTrack(tl,'video');
  if(next.error)return next;
  const id=next.tracks.at(-1).id;
  for(const {mediaId,start,len} of choices){
    next=addSequenceClip(next,'video',mediaId,{trackId:id,start,len,volume:0});
    if(next.error)return next;
  }
  return next;
}
