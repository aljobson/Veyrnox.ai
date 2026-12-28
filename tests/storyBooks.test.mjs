import test from 'node:test';
import assert from 'node:assert/strict';
import { openProject, projects } from '../app/veyrnox/_lib/motionProjects.mjs';
import { motionTemplates, readMotion, shotPrompt, startMotion } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { storyBooks, storyFrame } from '../app/veyrnox/_lib/storyBooks.mjs';
import { skillProject, storySkills } from '../app/veyrnox/_lib/storySkills.mjs';
import { agentStories } from '../app/veyrnox/_lib/storyPresets.mjs';
import { motionPricing } from '../app/veyrnox/_lib/motionDraft.js';

function projectFor(book) {
  const record = projects.find(entry=>entry.slug===book.slug);
  return openProject(record,startMotion(motionTemplates.find(t=>t.id===record.template)));
}

test('every book has its own three shots, captions and stable artwork through reordering and import',()=>{
  assert.equal(storyBooks.length,23);
  const instructions = new Set();
  for (const book of storyBooks) {
    const project=projectFor(book);
    assert.equal(project.scenes.length,3);
    for (const [i,scene] of project.scenes.entries()) {
      assert.equal(storyFrame(scene.storyFrame).book,book);
      assert.equal(storyFrame(scene.storyFrame).index,i);
      assert.ok(scene.line.trim() && scene.step.trim());
      assert.ok(shotPrompt(project,i).includes(scene.step));
      instructions.add(scene.step);
    }
    const reverse={...project,scenes:project.scenes.toReversed()};
    assert.deepEqual(readMotion(JSON.parse(JSON.stringify(reverse))),reverse);
    for (const value of ['__proto__','unlisted-3',{},['bridge-0']]) {
      project.scenes[0].storyFrame=value;
      assert.equal(readMotion(project).scenes[0].storyFrame,undefined);
    }
  }
  assert.equal(instructions.size,69);
});

test('all twelve story treatments generate four independent editable directions without hardcoded pricing',()=>{
  assert.equal(new Set(storySkills.map(s=>s.id)).size,12);
  for(const skill of storySkills){
    const project=skillProject(skill);
    assert.deepEqual(readMotion(project),project);
    assert.equal(new Set(project.scenes.map(s=>s.step)).size,4);
    project.subject='A new cast';
    project.scenes[2].step='They find their way home';
    const prompt=shotPrompt(project,2);
    assert.ok(prompt.includes(skill.treatment) && prompt.includes(project.subject));
    assert.ok(prompt.includes(project.scenes[2].step) && !prompt.includes(skill.sample));
    assert.equal(motionPricing([],project,0,'video',false,'',null).total,null);
  }
});

test('story prices use whole-sequence eligibility and switch models when a photo is added',()=>{
  const plain={id:'plain',modality:'text-to-video',credits:11,durations:[5],aspects:['16:9'],takesPrompt:true,promptMax:2000};
  const photo={...plain,id:'photo',modality:'image-to-video',credits:14,media:{image:{required:true}}};
  const models=[{...plain,id:'hidden',credits:1,gated:true},plain,photo];
  for(const project of [skillProject(storySkills[0]),{...projectFor(storyBooks[0]),ratio:'16:9'}]){
    const quote=ref=>motionPricing(models,project,0,'video',ref,'plain',5);
    assert.equal(quote(false).total,11*project.scenes.length);
    assert.equal(quote(true).total,14*project.scenes.length);
    assert.equal(quote(true).selected.id,'photo');
    project.scenes.at(-1).step='a'.repeat(200);
    const limit=shotPrompt(project,project.scenes.length-1).length-1;
    assert.equal(motionPricing([{...plain,promptMax:limit}],project,0,'video',false,'',5).total,null);
  }
});

test('agent briefs fit the planner limit and open the same editable skill',()=>{
  assert.equal(agentStories.length,12);
  for(const starter of agentStories){
    const skill=storySkills.find(item=>item.id===starter.id);
    assert.ok(starter.brief.includes(skill.sample) && starter.brief.includes(skill.treatment));
    assert.ok(starter.brief.length<=500);
    assert.equal(new URL(starter.href,'https://veyrnox.ai').searchParams.get('storySkill'),skill.id);
  }
});
