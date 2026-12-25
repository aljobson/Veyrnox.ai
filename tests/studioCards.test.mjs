import test from 'node:test';
import assert from 'node:assert/strict';
import { studioCards, studioProject } from '../app/veyrnox/_lib/studioCards.mjs';
import { readMotion, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { motionQuote } from '../app/veyrnox/_lib/motionDraft.js';

test('each card opens a distinct recoverable project with priced single or multi-shot directions',()=>{
  assert.equal(new Set(studioCards.map(card=>card.id)).size,91);
  const prompts=new Set();
  for(const card of studioCards){
    const project=studioProject(card);
    assert.equal(project.footage,false);
    const restored=readMotion(project);
    assert.ok(restored,card.id);
    assert.equal(restored.scenes.length,['sets','remixes'].includes(card.group)?3:1);
    const model={id:'test',credits:5,durations:[5],aspects:[project.ratio],takesPrompt:true,modality:'text-to-'+card.kind};
    const {total}=motionQuote([model],project,0,card.kind);
    assert.equal(total,5*project.scenes.length);
    assert.equal(motionQuote([],project,0,card.kind).total,null);
    for(const [index] of project.scenes.entries()){
      const prompt=shotPrompt(restored,index,card.kind);
      assert.equal(prompt,shotPrompt(project,index,card.kind));
      assert.equal(prompts.has(prompt),false,card.id);
      prompts.add(prompt);
    }
  }
  assert.equal(prompts.size,139);
});
