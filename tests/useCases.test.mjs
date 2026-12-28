import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUseCases } from '../app/veyrnox/_lib/useCaseGroups.mjs';
import { searchUseCases } from '../app/veyrnox/_lib/searchUseCases.mjs';
import { caseTabs, looks } from '../lib/i18n/messages/motion/useCases.mjs';
import { studioShortcut } from '../app/veyrnox/_lib/studioShortcuts.mjs';
import { artDirections } from '../app/veyrnox/_lib/motionArt.mjs';
import { mockups } from '../app/veyrnox/_lib/motionMockups.mjs';
import { motionTemplates } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { directoryEntries } from '../app/veyrnox/_lib/projectKits.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { storyLink } from '../app/veyrnox/_lib/studioShortcuts.mjs';
import { storySkills } from '../app/veyrnox/_lib/storyPresets.mjs';
import { motionText } from '../app/veyrnox/_lib/motionText.js';
import { publicEffectCards } from '../lib/clientTemplates.js';

const say = motionText(key=>key);
const effects=publicEffectCards();
const groups=caseTabs.flatMap(([id])=>buildUseCases(id,effects,[],say));
const links=groups.flatMap(group=>group.items);
const urls=new Set(links.map(card=>card.href));

test('Every card opens one named local destination, including with pricing offline',()=>{
  assert.equal(urls.size,links.length);
  for(const group of groups) {
    assert.ok(group.items.length && group.title,group.id);
    for(const {href,name,poster,video,price} of group.items) {
      assert.ok(name && poster && !poster.includes('null.'),href);
      assert.match(href,/^\/(app\/|presets\/)/);
      assert.match(poster,/^\/[^/]/);
      if(video)assert.match(video,/^\/[^/]/);
      assert.ok(!price);
    }
  }
  for(const effect of effects) {
    assert.ok(urls.has('/presets/'+effect.id));
    assert.deepEqual(Object.keys(effect).sort(),['category','id','name','photo','poster','video']);
  }
  assert.equal(links.filter(x=>x.href.includes('?series=')).length,directoryEntries('').length);
  for(const skill of storySkills)assert.ok(urls.has(storyLink(skill.id)));
});

test('Treatments and surfaces start at the exact matching control',()=>{
  assert.equal(looks.length,artDirections.length);
  for (const [i,motion] of looks.entries()) {
    assert.ok(motionMedia(motion) && motionTemplates.some(t=>t.id===motion),motion);
    const params=new URLSearchParams({motion,desk:'art',look:i});
    assert.ok(urls.has('/app/templates?'+params+'#motion-templates'));
    assert.equal(studioShortcut(params).treatment,i);
  }
  for(const surface of mockups){
    const params=new URLSearchParams({motion:'mockup',desk:'mock',surface});
    assert.ok(urls.has('/app/templates?'+params+'#motion-templates'));
    assert.equal(studioShortcut(params).treatment,surface);
  }
  for(const look of ['-1','01','999','9.1','__proto__','']){
    assert.equal(studioShortcut(new URLSearchParams({motion:'skin',desk:'art',look})),undefined);
  }
  assert.equal(studioShortcut(new URLSearchParams('motion=mockup&desk=mock&surface=bad')),undefined);
});

test('Search combines shelf and item words, accents and hyphen variants without changing cards',()=>{
  const cases=[{id:'demo',title:'Café',items:[{name:'E-commerce video',keywords:'store'}]}];
  assert.deepEqual(searchUseCases(cases,'  cafe ecommerce store '),cases);
  assert.deepEqual(searchUseCases(cases,'  '),cases);
  assert.deepEqual(searchUseCases(cases,'('),[]);
  assert.equal(cases[0].items.length,1);
});
