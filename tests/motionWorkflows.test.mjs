import test from 'node:test';
import assert from 'node:assert/strict';
import { collections, motionTemplates, readMotion, shotPrompt, startMotion } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { plans, additionalPlans, planTreatment, articleBeats, savedDetails } from '../app/veyrnox/_lib/motionPlans.mjs';
import { goals, starts, filterState } from '../app/veyrnox/_lib/motionDiscovery.mjs';
import { formats } from '../app/veyrnox/_lib/motionFormats.mjs';
import { motionQuote, clipLengths } from '../app/veyrnox/_lib/motionDraft.js';
import { validShotCount, currentPrice } from '../app/veyrnox/_lib/motionSequence.js';

const project=startMotion(motionTemplates[0]);
const model={id:'sample',modality:'text-to-video',takesPrompt:true,aspects:['9:16'],promptMax:2000,durations:[5,10],credits:9};

test('all goals and starting tools resolve to real catalogue entries',()=>{
  for(const list of Object.values(goals)) {
    assert.ok(list.every(group=>collections.some(item=>item.id===group)));
  }
  for(const [,id] of starts) assert.ok(motionTemplates.some(template=>template.id===id));
  assert.deepEqual(filterState(new URLSearchParams('goal=shop&collection=motion-all&frame=1:1'),collections),
    {expanded:true,group:'',intent:'shop',aspect:'1:1'});
  assert.equal(filterState(new URLSearchParams('goal=constructor&frame=invalid'),collections).expanded,false);
});

test('story choices, saved fields, render treatment and each workspace format survive review',()=>{
  assert.equal(new Set([...plans,...additionalPlans]).size,89);
  assert.equal(Object.keys(formats).length,10);
  for (const ratio of Object.keys(formats)) {
    const restored=readMotion({...project,ratio,treatment:planTreatment('clay'),elements:{productDetail:'Canvas case'}});
    assert.equal(restored.ratio,ratio);
    assert.match(shotPrompt(restored,0),/Canvas case.*clay figures/);
  }
  const record={name:'Shop',details:{prop:'  Coat  ',url:'ignored'}};
  assert.deepEqual(savedDetails([record]),[{name:'Shop',details:{prop:'Coat'}}]);
  assert.equal(savedDetails([{name:'Invalid',details:{prop:'x'.repeat(101)}}]),null);
  const lines=articleBeats(Array.from({length:26},(_,i)=>'Line '+i+'.').join(' ')).split('\n');
  assert.equal(lines.length,8);
  assert.equal(lines[0],'Line 0.');
  assert.equal(lines.at(-1),'Line 25.');
  assert.ok(articleBeats('a'.repeat(1600)).split('\n').every(line=>line.length<=100));
});

test('duration selection and version count retain the quoted model and charge ceiling',()=>{
  assert.deepEqual(clipLengths([model],project,0,false),[5,10]);
  const quote=motionQuote([model],project,0,'video',false,'',10);
  assert.equal(quote.selected.draft.durationSeconds,10);
  assert.equal(motionQuote([model],project,0,'video',false,'',20).total,null);
  const plan={model:model.id,project,kind:'video',variantScene:2,shots:Array.from({length:4},()=>({})),
    seconds:10,aspect:'9:16',length:'10s',credits:quote.selected.credits};
  assert.equal(currentPrice(plan,[model]),true);
  assert.equal(currentPrice(plan,[{...model,credits:99}]),false);
  assert.equal(currentPrice(plan,[{...model,durations:[5]}]),false);
  assert.equal(validShotCount({...plan,variantScene:3},project),false);
  assert.equal(validShotCount({...plan,shots:[]},project),false);
  assert.equal(validShotCount({...plan,shots:[...plan.shots,{}]},project),false);
  assert.equal(validShotCount({...plan,garment:[{},{}]},project),false);
  const fixed={...model,presentation:{fixedDurationLabel:'8s'},durations:[5]};
  assert.deepEqual(clipLengths([fixed],project,0,false),[]);
  assert.equal(currentPrice({...plan,length:'8s',seconds:5,credits:9},[fixed]),true);
});
