import test from 'node:test';
import assert from 'node:assert/strict';
import { videoPlan, turnContexts } from '../app/veyrnox/_lib/studioSkills.js';
import { matchesVideo } from '../app/veyrnox/_lib/videoDraftFit.js';
import { stageChatStudioDraft } from '../app/veyrnox/_lib/chatStudioDraft.js';
import { takeStudioDraft } from '../app/veyrnox/_lib/landingDraft.js';
const m = {id:'v', kind:'video', credits:4, aspects:['16:9','9:16'], durations:[5,10]};
const block = fields => ['```studio',JSON.stringify({model:'v',prompt:'a lake',...fields}),'```'].join('\n');
const plan = (request, text, model=m) => videoPlan(text,[model],{},request,true);
test('own preceding request survives stars, followup and later turns',()=>{
  const a={role:'assistant'}, b={role:'assistant'};
  const turns=turnContexts([{role:'user',content:'Make a 5 second video 9 ： 16'},a,{role:'user',content:'Make it brighter'},b,{role:'user',content:'16:9'}]);
  for(const reply of [a,b]) for(const aspect of [undefined,'16:9']){
    const [card]=plan(turns.get(reply),block({aspect})).cards;
    assert.equal(card.aspect,'9:16');
    assert.equal(card.durationSeconds,5);
  }
});
test('unsupported and conflicting choices never stage',()=>{
  for(const request of ['4:3','15s','9:16 or 16:9','5 to 10 seconds']) assert.ok(plan(request,block()).issue);
  assert.ok(plan('9:16',block({prompt:'landscape orientation'})).issue);
  assert.ok(plan('video',block({aspect:'4:3'})).issue);
  assert.ok(plan('5s',block(),{...m,durations:[]}).issue);
  assert.ok(plan('5s',block(),{...m,durations:[5],media:{video:{required:true,maxSeconds:5}}}).issue);
});
test('actual length differs from priced option and storage is one use',()=>{
  for(const presentation of [{durationByOption:{5:8}},{fixedDurationLabel:'8s'}]){
    const model={...m,durations:[5],presentation};
    assert.ok(plan('5s',block(),model).issue);
    const [card]=plan('8s 9:16',block(),model).cards;
    assert.deepEqual([card.durationSeconds,card.videoFit.seconds,card.credits],[5,8,4]);
    let data; const store={setItem:(_,v)=>data=v,getItem:()=>data,removeItem:()=>data=null};
    const url=stageChatStudioDraft(store,card,null,100);
    assert.match(url,/videoFit=/); assert.ok(!url.includes('lake'));
    const draft=takeStudioDraft(store,'v',101);
    assert.ok(matchesVideo(model,draft)); assert.ok(!matchesVideo({...model,credits:8},draft));
    assert.ok(!matchesVideo(m,draft)); assert.equal(takeStudioDraft(store,'v',102),null);
    stageChatStudioDraft(store,card,null,100); assert.equal(takeStudioDraft(store,'v',1e9),null);
  }
});
test('boards are checked before truncation or dropping malformed blocks',()=>{
  const request='Three shots, 15 seconds in total 9:16';
  const board=ids=>ids.map(shot=>block({shot,shotCount:3,prompt:'scene '+shot,durationSeconds:5})).join('\n');
  const good=board([1,2,3]);
  assert.deepEqual(plan(request,good).cards.map(d=>[d.prompt,d.credits]),[['scene 1',4],['scene 2',4],['scene 3',4]]);
  for(const text of [block(),board([1,2]),board([2,1,3]),board([1,1,3]),good.replace('{"model":"v","prompt":"scene 2','{bad'),board([1,2,3,4,5,6,7])]) assert.ok(plan(request,text).issue);
  assert.ok(plan(request,good,{...m,presentation:{fixedDurationLabel:'8s'}}).issue);
  assert.ok(plan('one continuous 15s video',good).issue);
  assert.ok(plan('3 shots 16s total',good).issue);
});
