import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialBriefs, commercialProject, findBrief, matchedReferences, selectedAngles,
  projectPrice, splitScript, compareProducts, usesPresenter, requiresPhoto } from '../app/veyrnox/_lib/commercialProjects.mjs';
import { premieres, illustrated, storyFrame } from '../app/veyrnox/_lib/storyBooks.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { projects, openProject } from '../app/veyrnox/_lib/motionProjects.mjs';
import { motionTemplates, startMotion, readMotion, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { planSequence, currentPrice } from '../app/veyrnox/_lib/motionSequence.js';

test('featured shorts have unique scenes, complete captions and importable animation keys',()=>{
  assert.equal(premieres.length,28);
  assert.equal(new Set(illustrated.map(b=>b.key)).size,illustrated.length);
  const steps=new Set();
  for (const book of premieres) {
    const record=projects.find(p=>p.slug===book.slug);
    const draft=openProject(record,startMotion(motionTemplates.find(t=>t.id===record.template)));
    assert.deepEqual(readMotion(draft),draft);
    for(const [i,scene] of draft.scenes.entries()) {
      assert.deepEqual(storyFrame(scene.storyFrame),{book,index:i});
      assert.ok(scene.line.trim() && shotPrompt(draft,i).includes(scene.step));
      steps.add(scene.step);
    }
  }
  assert.equal(steps.size,84);
});

test('every commerce card has a unique destination, editable angles and a reviewed media key',()=>{
  assert.equal(commercialBriefs.filter(b=>b.shelf==='marketing').length,29);
  assert.equal(commercialBriefs.filter(b=>b.shelf==='shop').length,28);
  assert.equal(findBrief('__proto__'),undefined);
  for (const brief of commercialBriefs) {
    assert.equal(findBrief(brief.key),brief);
    const project=commercialProject(brief);
    assert.ok(motionMedia(project.template));
    assert.deepEqual(readMotion(project),project);
    assert.equal(new Set(brief.steps).size,brief.lines?4:3);
    if(brief.lines) assert.ok(project.scenes.every(s=>s.line.trim()));
    project.subject='My specific product';
    project.product={sku:'SKU-314',url:''};
    const picked=selectedAngles(project,[1]);
    assert.deepEqual(readMotion(picked),picked);
    assert.equal(picked.scenes[1].step,brief.steps[2]);
    assert.equal(picked.product.sku,'SKU-314');
    const prompt=shotPrompt(picked,1,brief.kind);
    assert.ok(prompt.includes(picked.subject) && prompt.includes(brief.steps[2]));
    assert.ok(!prompt.includes('SKU-314') && !prompt.includes(brief.subject));
    assert.equal(selectedAngles(project,project.scenes.map((_,index)=>index)),null);
  }
});

const image={id:'photo',name:'Photo',aspects:['1:1','3:4'],credits:7,promptMax:4000,
  takesPrompt:true,modality:'image-to-image',media:{image:{maxFiles:1}}};
test('fit requires a two-photo route, and inactive or incomplete routes never produce a total',()=>{
  const brief=findBrief('fitting');
  const project=commercialProject(brief);
  const pair={...image,media:{image:{maxFiles:2}}};
  assert.equal(projectPrice([image],project,brief).total,null);
  assert.equal(projectPrice([{...pair,gated:true}],project,brief).total,null);
  assert.equal(projectPrice([pair],project,brief).total,21);
  assert.equal(projectPrice([pair],selectedAngles(project,[2]),brief).total,14);
  project.scenes[2].step='x'.repeat(5000);
  assert.equal(projectPrice([pair],project,brief).total,null);
});
test('one reference per selected shot and the current price must agree before submission',()=>{
  const brief=findBrief('catalogue');
  const project=selectedAngles(commercialProject(brief),[0]);
  const plain={...image,modality:'text-to-image',media:{}};
  const quote=projectPrice([plain],project,brief);
  assert.equal(quote.total,14);
  const plan=planSequence(project,'image',quote.selected);
  assert.equal(plan.shots.length,2);
  assert.equal(currentPrice(plan,[plain]),true);
  assert.equal(currentPrice(plan,[{...plain,credits:8}]),false);
});
test('paired comparisons retain A/B order and caption import rejects truncation',()=>{
  assert.equal(commercialBriefs.filter(compareProducts).length,2);
  assert.equal(commercialBriefs.filter(usesPresenter).length,4);
  assert.equal(commercialBriefs.filter(requiresPhoto).length,7);
  assert.deepEqual(matchedReferences({id:'person'},{id:'item'},true),['person','item','item','person']);
  assert.equal(matchedReferences({id:'a'},null),null);
  assert.equal(matchedReferences({id:'a'},{id:'a'}),null);
  assert.deepEqual(matchedReferences({id:'a'},{id:'b'}),['a','b','a','b']);
  assert.equal(splitScript('one\ntwo'),null);
  assert.equal(splitScript('one\ntwo\nthree\nfour\nfive'),null);
  assert.equal(splitScript('one\ntwo\nthree\n'+'x'.repeat(101)),null);
  assert.deepEqual(splitScript(' One \r\nTwo\n\nThree\nFour'),['One','Two','Three','Four']);
});
