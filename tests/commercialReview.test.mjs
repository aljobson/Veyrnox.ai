import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialBriefs, commercialProject, briefLooks, lookElements, finishRatios,
  finishSources, finishLayout, findBrief, selectedAngles } from '../app/veyrnox/_lib/commercialProjects.mjs';
import { formats } from '../app/veyrnox/_lib/motionFormats.mjs';
import { readMotion, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';

const cards=commercialBriefs.filter(brief=>brief.key!=='product-film');
test('alternative looks survive project import and reach all shots without changing the SKU or base copy',()=>{
  assert.equal(cards.length,56);
  for(const brief of cards){
    const base=commercialProject(brief);
    base.product={url:'',sku:'sample-inventory'};
    base.elements={productDetail:'Woven fabric'};
    const options=briefLooks(brief);
    assert.equal(options.length,2);
    assert.equal(new Set(options.map(([name])=>name)).size,2);
    for(const [i,[name,line]] of options.entries()){
      assert(name.trim() && line.trim());
      const draft={...base,elements:lookElements(base,brief,i)};
      assert.deepEqual(readMotion(draft),draft);
      for(const [n,scene] of draft.scenes.entries()){
        const prompt=shotPrompt(draft,n,brief.kind,brief.key==='fitting');
        assert.ok(prompt.includes(line) && prompt.includes('Woven fabric') && prompt.includes(scene.step));
        assert(!prompt.includes(base.product.sku));
      }
      assert.deepEqual(lookElements(draft,brief,-1),base.elements);
    }
    assert.deepEqual(selectedAngles(base,[1]).elements,base.elements);
  }
});

test('all output formats reflow copy and keep the generation project and its selected ratio intact',()=>{
  for(const brief of cards){
    const p=commercialProject(brief);
    const sizes=finishRatios(brief,p.ratio);
    assert.equal(sizes.length,new Set(sizes).size);
    assert.equal(sizes[0],brief.key==='pins-ad'?'2:3':p.ratio);
    for(const ratio of sizes){
      assert(formats[ratio]);
      const d=finishLayout(p,ratio,false);
      assert.equal(d.ratio,ratio);
      assert.deepEqual(readMotion(d),d);
      assert.deepEqual(d.scenes.map(s=>s.line),p.scenes.map(s=>s.line));
      if(ratio==='9:16')assert(d.scenes.every(s=>s.position==='middle'));
      const demo=finishLayout(p,ratio,true);
      assert.match(demo.brand,/Sample/);
      assert.equal(demo.footage,true);
      assert.deepEqual(readMotion(demo),demo);
    }
    assert.deepEqual(p,commercialProject(brief));
  }
});

test('finished images follow the same reference assignments as generation and fail closed on missing shots',()=>{
  const a={},b={},c={};
  for(const key of ['creator-compare','compare-ad','creator-use','story-ad','customer-story','creator-ad']){
    const brief=findBrief(key);
    assert.equal(finishSources(brief,[a],4),null);
    assert.equal(finishSources(brief,[a,a],4),null);
    assert.equal(finishSources(brief,[a,b],3),null);
    const mapped=finishSources(brief,[a,b],4);
    const expected=key.includes('compare')?[a,b,a,b]:[a,b,b,a];
    mapped.forEach((source,i)=>assert.equal(source,expected[i]));
  }
  for(const key of ['product-orbit','fitting']){
    assert.equal(finishSources(findBrief(key),[a],3),null);
    assert.deepEqual(finishSources(findBrief(key),[a,b,c],3),[a,b,c]);
  }
  assert.deepEqual(finishSources(findBrief('packshot'),[a],3),[a,a,a]);
  assert.equal(finishSources(findBrief('packshot'),[a,b],3),null);
});

test('continuous product spin keeps the same footage across cuts and removes extra camera moves',()=>{
  const original=commercialProject(findBrief('product-orbit'));
  const layout=finishLayout(original,'4:5',false,2);
  assert.equal(layout.transition,'cut');
  assert.equal(layout.seconds,2);
  assert(layout.scenes.every(s=>s.camera.move==='still'));
  assert.deepEqual(readMotion(layout),layout);
  assert.notEqual(original.scenes[0].camera.move,'still');
});

test('footage-specific sample captions stay separate from edits and finished media',()=>{
  const brief=findBrief('facebook-ad');
  const p=commercialProject(brief);
  const lines=(project,stock)=>finishLayout(project,'1:1',stock,0,brief).scenes.map(s=>s.line);
  const example=lines(p,true);
  assert.equal(example[0],'Made for the journey');
  assert.deepEqual(lines(selectedAngles(p,[0]),true),example.slice(1));
  assert.deepEqual(lines(p,false),brief.lines);
  p.scenes[0].line='Approved customer copy';
  assert.deepEqual(lines(p,true),['Approved customer copy',...brief.lines.slice(1)]);
});
