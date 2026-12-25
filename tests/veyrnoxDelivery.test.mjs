import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { workflowOffers } from '../app/veyrnox/_lib/createWorkflows.js';
import { workflowPresets } from '../app/veyrnox/_lib/workflowPresets.mjs';
import { remixMedia } from '../app/veyrnox/_lib/remixMedia.mjs';
import { studioCards, studioProject } from '../app/veyrnox/_lib/studioCards.mjs';
import { exportSize } from '../app/veyrnox/_lib/imageExport.mjs';

test('video presets quote only published tiers and never invent Pro on a base-only offer',()=>{
  const model = {
    id:'veo-3.1-lite-kie', kind:'video', name:'Lite', modality:'text-to-video', takesPrompt:true,
    credits:23, durations:[5], presentation:{fixedDurationLabel:'8s'}, resolutionTiers:{base:'720p',options:[{id:'720p',multiplier:1},{id:'1080p',multiplier:34/23}]},
  };
  const rows = item=>workflowPresets(workflowOffers([item],'video'),model.modality)
    .map(({key,quote})=>[key,quote.resolution,quote.price]);
  assert.deepEqual(rows(model),[['basic','720p',23],['pro','1080p',34]]);
  assert.deepEqual(rows({...model,resolutionTiers:{base:'720p',options:model.resolutionTiers.options.slice(0,1)}}),[['basic','720p',23]]);
  assert.deepEqual(rows({...model,gated:true}),[]);
  assert.deepEqual(rows({...model,premium:true}),[]);
});

test('each remix maps to its own video and three matching editable shots',()=>{
  const seen=new Set();
  for(const card of studioCards.filter(item=>item.group==='remixes')){
    const {poster,src,cue}=remixMedia(card.id);
    assert.ok(statSync('public'+poster).size>0);
    assert.ok(statSync('public'+src).size>0);
    assert.deepEqual(cue,[0,2.5,5]);
    assert.deepEqual(studioProject(card).scenes.map(item=>item.step),card.steps);
    assert.notDeepEqual(card.steps,card.alternative.steps);
    seen.add(src);
  }
  assert.equal(seen.size,4);
  assert.equal(remixMedia('../outside'),null);
});

test('image export preserves orientation at each selectable long edge',()=>{
  for(const n of [1024,2048,4096]){
    assert.deepEqual(exportSize(900,1600,n),{width:n*9/16,height:n});
    assert.deepEqual(exportSize(1600,900,n),{width:n,height:n*9/16});
    assert.deepEqual(exportSize(100,100,n),{width:n,height:n});
  }
});
