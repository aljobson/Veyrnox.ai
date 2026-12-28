import test from 'node:test';
import assert from 'node:assert/strict';
import { emptySequence, addSequenceMedia, addSequenceClip } from '../app/veyrnox/_lib/editorSequence.mjs';
import { insertCaptions } from '../app/veyrnox/_lib/editorCaptions.mjs';
import { insertCutaways, suggestCutaways } from '../app/veyrnox/_lib/editorCutaways.mjs';
import { validateSequence } from '../app/veyrnox/_lib/editorSequenceValidation.mjs';

function example() {
  let tl=emptySequence();
  for(const [id,name] of [['a','main.mov'],['b','forest-trail.mp4'],['c','clouds.mp4'],['d','Café.jpg']]){
    tl=addSequenceMedia(tl,{id,name,kind:id==='d'?'image':'video',frames:180,width:640,height:360,hasAudio:id!=='d'});
  }
  tl=addSequenceClip(tl,'video','a',{len:165});
  return insertCaptions(tl,[
    {start:30,len:45,text:'Clouds over the FOREST trail'},
    {start:120,len:60,text:'Pause at the cafe\u0301'},
  ]);
}
const local=new Set(['a','b','c','d']);
test('match the most specific filename, normalize accents and clamp inserts to the underlying clip',()=>{
  const tl=example();
  const choices=suggestCutaways(tl,'all',local);
  assert.deepEqual(choices.map(c=>[c.mediaId,c.start,c.len]),[['b',30,45],['d',120,45]]);
  const next=insertCutaways(tl,choices);
  assert.ok(!validateSequence(next));
  assert.equal(next.video.length,3);
  assert.equal(next.tracks.length,tl.tracks.length+1);
  assert.deepEqual(next.video[0],tl.video[0]);
  assert.deepEqual(next.text,tl.text);
  assert.deepEqual(next.audio,tl.audio);
  assert.ok(next.video.slice(1).every(c=>c.volume===0 && c.trackId===next.tracks.at(-1).id));
  assert.deepEqual(suggestCutaways(next,'all',local),[]);
});
test('skip offline files, irrelevant tracks, gaps and occupied intervals',()=>{
  const tl=example();
  assert.deepEqual(suggestCutaways(tl,'all',new Set(['a'])),[]);
  assert.deepEqual(suggestCutaways(tl,'all',new Set(['b'])),[]);
  assert.deepEqual(suggestCutaways(tl,'text-55',local),[]);
  assert.deepEqual(suggestCutaways({...tl,video:[]},'all',local),[]);
  const first=suggestCutaways(tl,'text-0',new Set(['a','c']))[0];
  assert.equal(first.mediaId,'c');
  assert.equal(insertCutaways(tl,[]),tl);
  const overlay=insertCutaways(tl,[{...first,start:52}]);
  assert.equal(suggestCutaways(overlay,'all',local)[0].len,22);
});
