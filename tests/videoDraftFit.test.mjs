import test from 'node:test';
import assert from 'node:assert/strict';
import { videoPlan, turnContexts } from '../app/veyrnox/_lib/studioSkills.js';
import { matchesVideo } from '../app/veyrnox/_lib/videoDraftFit.js';
import { stageChatStudioDraft } from '../app/veyrnox/_lib/chatStudioDraft.js';
import { videoSession } from '../app/veyrnox/_lib/videoTransfer.js';
import { takeVideoDraft } from '../app/veyrnox/_lib/landingDraft.js';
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
  globalThis.localStorage = {getItem:key=>key==='veyrnox_supabase_session'?JSON.stringify({expires_at:1,cookie_session:true,user:{id:'synthetic'}}):null};
  for(const presentation of [{durationByOption:{5:8}},{fixedDurationLabel:'8s'}]){
    const model={...m,durations:[5],presentation};
    assert.ok(plan('5s',block(),model).issue);
    const [card]=plan('8s 9:16',block(),model).cards;
    assert.deepEqual([card.durationSeconds,card.videoFit.seconds,card.credits],[5,8,4]);
    let data; const store={setItem:(_,v)=>data=v,getItem:()=>data,removeItem:()=>data=null};
    const url=stageChatStudioDraft(store,card,null,100,videoSession());
    assert.match(url,/videoFit=/); assert.ok(!url.includes('lake'));
    const key = new URL(url,'https://example.test').searchParams.get('videoFit');
    const draft=takeVideoDraft(key,'v',101);
    assert.ok(matchesVideo(model,draft)); assert.ok(!matchesVideo({...model,credits:8},draft));
    assert.ok(!matchesVideo(m,draft)); assert.equal(takeVideoDraft(key,'v',102),null);
    const again = stageChatStudioDraft(store,card,null,100,videoSession());
    assert.equal(takeVideoDraft(again.split('videoFit=')[1],'v',1e9),null);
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

test('localized output lengths and elapsed time never fall back to a shorter clip',()=>{
  for(const unit of ['seconds','secondes','Sekunden','segundos','секунд','ثوان','सेकंड','秒','초']) {
    assert.ok(plan('7 '+unit,block({durationSeconds:10})).issue,unit);
    assert.equal(plan('10 '+unit,block()).cards[0]?.durationSeconds,10,unit);
  }
  for(const request of ['lasting 00:10','١٠ ثوان','१० सेकंड','10秒間','10초']) assert.equal(plan(request,block()).cards[0]?.durationSeconds,10,request);
  assert.ok(plan('twelve second clip',block()).issue);
  assert.equal(plan('video at 00:10 in format 9:16',block()).issue,'clarify');
});
test('visible promises, direction and authorization for separate clips',()=>{
  for(const request of ['format 9:16','video at 9:16','Make a vertical video','portrait video']) {
    assert.equal(plan(request,block({aspect:'16:9'})).cards[0]?.aspect,'9:16');
    assert.ok(plan(request,block({prompt:'A lake, horizontal orientation'})).issue);
  }
  assert.ok(plan('Make a horizontal video 9:16',block()).issue);
  assert.ok(plan('Make a video','Three shots, 15 seconds in total.\n'+block()).issue);
  const board=[1,2,3].map(shot=>block({shot,shotCount:3,durationSeconds:5})).join('\n');
  assert.ok(plan('make one 15 second video',board).issue);
  assert.ok(plan('15 seconds',board).issue);
  assert.equal(plan('Three shots, 5 seconds per scene',board).cards.length,3);
});
test('private transfer rejects switches, sign-out, replay and future records without touching unrelated storage',()=>{
  let id = 'alice';
  globalThis.localStorage = {getItem:key=>key==='veyrnox_supabase_session'&&id?JSON.stringify({expires_at:1,cookie_session:true,user:{id}}):null};
  const [card]=plan('9:16',block()).cards;
  const store={setItem:()=>assert.fail('overwrote unrelated draft')};
  for(const next of ['bob',null]) {
    id='alice'; const start=videoSession();
    const url=stageChatStudioDraft(store,card,null,100,start);
    id=next;
    assert.equal(stageChatStudioDraft(store,card,null,101,start),null);
    assert.equal(takeVideoDraft(url.split('videoFit=')[1],'v',102),null);
    id='alice'; assert.notEqual(start,videoSession());
  }
  const url=stageChatStudioDraft(store,card,null,100,videoSession());
  assert.equal(takeVideoDraft(url.split('videoFit=')[1],'v',99),null);
});

test('ratios and timestamps do not count clips, elapsed duration is consumed once',()=>{
  for(const request of ['Make a 9:16 video lasting 00:10','Make a 9:16 video lasting 10 seconds','Make a video lasting 00:10 seconds in portrait','9:16 video of a landscape, 10 Sek.','10-sekündiges Video 9:16','9:16 clip 10 seg']) {
    const card=plan(request,'Here is your 9:16 video.\n'+block({aspect:'16:9'})).cards[0];
    assert.deepEqual([card?.aspect,card?.durationSeconds],['9:16',10],request);
  }
  for(const cue of ['15 seg','15 sek','1 минуту','دقيقة واحدة','1分','1분','एक मिनट','un minuto','at 00:10']) assert.ok(plan(cue,block()).issue,cue);
  for(const cue of ['초원의 동영상','秒表','seconds before sunrise','16:9 video','Make a 5 second 9:16 clip']) assert.equal(plan(cue,block()).cards.length,1,cue);
  for(const prose of ['It takes about 2 minutes to render.', 'You can also make it 10 seconds.', 'I can also split this into three shots.', 'The camera moves for the first 2 seconds, then holds.']) assert.equal(plan('5s',prose+'\n'+block()).cards.length,1,prose);
});
test('one requested output and explicit totals cannot be changed by scene descriptions',()=>{
  const board=[1,2,3].map(shot=>block({shot,shotCount:3,durationSeconds:5})).join('\n');
  for(const request of ['Make one 15s video in three shots','Make a 15-second video in three shots','Three shots, 5 seconds total, each with a different animal','Three shots, 5 seconds each, 10 seconds total']) assert.ok(plan(request,board).issue,request);
  assert.equal(plan('Three shots, 5 seconds each, 15 seconds total',board).cards.length,3);
});

test('price check ignores repeated presses, retries in place and requires review before navigation',async t=>{
  const {hookHarness,nodes}=await import('./helpers/editorRoundHarness.mjs');
  const h=hookHarness(), pushes=[], session={};
  const {StudioDraftCards}=h.load('app/veyrnox/_components/chat/StudioDraftCards.js',{
    '../../../../components/I18nProvider':{useI18n:()=>({locale:'en',t:k=>k})},
    '../../../../lib/i18n/translate.mjs':{pluralKey:()=>''},
    'next/navigation':{useRouter:()=>({push:path=>pushes.push(path)})},
    '../../_lib/studioSkills':await import('../app/veyrnox/_lib/studioSkills.js'),
    '../../_lib/useCatalog':{fromApi:x=>x},
    '../../_lib/videoTransfer':{videoSession:()=>session},
    '../../_lib/chatStudioDraft':{stageChatStudioDraft:()=>'/app/create'},
  });
  const props={models:[m],request:'9:16 video lasting 10 seconds',text:block(),live:true};
  const render=()=>nodes(h.render(StudioDraftCards,props)).find(n=>n.type==='button').props;
  const currentTarget={isConnected:true};
  let finish;
  const fetcher=t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>{finish=resolve;}));
  const click=()=>render().onClick({currentTarget});
  const wait=click(); await click();
  assert.equal(fetcher.mock.callCount(),1);
  assert.equal(render()['aria-disabled'],true);
  finish({ok:false}); await wait;
  assert.equal(render().children,'app.chat.drafts.retry');
  for(const price of [8,8]){
    const checking=click();
    assert.equal(pushes.length,0);
    finish(Response.json({models:[{...m,credits:price}]})); await checking;
  }
  assert.deepEqual(pushes,['/app/create']);
  h.dispose();
});
