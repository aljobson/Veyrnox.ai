import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directoryEntries,findKit,findSeries,kitDraft,seriesList} from '../app/veyrnox/_lib/projectKits.mjs';
import {motionMedia} from '../app/veyrnox/_lib/motionMedia.mjs';
import {readMotion,shotPrompt,startMotion} from '../app/veyrnox/_lib/motionTemplates.mjs';
import {projects,openProject} from '../app/veyrnox/_lib/motionProjects.mjs';
import {finishLayout} from '../app/veyrnox/_lib/commercialProjects.mjs';

const directory=directoryEntries('');
test('every collection leads to usable, distinct projects with media',()=>{
  assert.equal(new Set(seriesList.map(s=>s.id)).size,seriesList.length);
  assert.equal(new Set(directory.map(d=>d.name)).size,directory.length);
  assert.ok(directory.length>=454);
  for(const {id,items} of seriesList){
    assert.equal(findSeries(id).id,id);
    assert.deepEqual(directoryEntries(id).map(d=>d.token),items);
    assert.equal(new Set(items).size,items.length);
  }
  for(const {token,project,poster,brief,name} of directory){
    assert.ok(name && motionMedia(brief?.preview || project.template),token);
    assert.deepEqual(readMotion(project),project,token);
    if(brief?.id && brief.guide)assert.match(poster,/^\/(showcase|motion-previews)\//);
    for(const [i,scene] of project.scenes.entries()){
      assert.ok(scene.step && shotPrompt(project,i,brief?.kind || 'video').includes(scene.step),token);
    }
  }
});

test('library, filtered gallery and direct links agree on original three-shot drafts',()=>{
  const steps=new Set();
  for(const {slug,token,project,template} of directory.filter(d=>d.token.startsWith('project:'))){
    const record=projects.find(p=>p.slug===slug);
    assert.deepEqual(kitDraft(findKit(slug)),project,token);
    assert.deepEqual(openProject(record,startMotion(template)),project,token);
    assert.equal(project.scenes.length,3);
    for(const {step} of project.scenes){
      assert.ok(!steps.has(step),step);
      steps.add(step);
    }
  }
  assert.ok(steps.size>=576);
  assert.equal(directoryEntries('image-sets','camera')[0].slug,'set-optics');
  assert.equal(directoryEntries('photography','Loose   TEA')[0].slug,'shot-tea');
  assert.equal(directoryEntries('image-sets','no matching kit').length,0);
});

test('export guides never overwrite user images or the saved project',()=>{
  for(const {project,brief,token} of directory.filter(d=>d.brief?.guide)){
    const before=structuredClone(project);
    const sample=finishLayout(project,project.ratio,true,0,brief,true);
    assert.equal(sample.scenes[0].title,brief.name.slice(0,60));
    assert.ok(sample.scenes[0].line,token);
    for(const stock of [true,false]){
      const output=finishLayout(project,project.ratio,stock,0,brief,!stock);
      assert.deepEqual(output.scenes.map(s=>s.line),before.scenes.map(s=>s.line),token);
    }
    assert.deepEqual(project,before,token);
  }
});
