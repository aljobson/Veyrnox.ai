import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionGuide } from '../lib/i18n/messages/motion/collectionGuide.mjs';
import { commercialBriefs } from '../lib/i18n/messages/motion/commercialBriefs.mjs';
import { projects } from '../app/veyrnox/_lib/motionProjects.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { motionTemplates } from '../app/veyrnox/_lib/motionTemplates.mjs';

const groups=new Map(collectionGuide.map(({id,items})=>[id,items]));

test('directory groups have unique handles and every item resolves to an editor with a preview',()=>{
  const catalog=new Map([
    ...projects.map(item=>['project:'+item.slug,item.template]),
    ...commercialBriefs.map(item=>['brief:'+item.key,item.template]),
    ...motionTemplates.map(item=>['motion:'+item.id,item.id]),
  ]);
  const templates=new Set(motionTemplates.map(t=>t.id));
  assert.equal(groups.size,collectionGuide.length);
  assert.equal(new Set(collectionGuide.map(g=>g.name)).size,groups.size);
  for(const {id,name,items} of collectionGuide){
    assert.match(id,/^[a-z][a-z0-9-]*$/);
    assert.ok(name.trim() && items.length>=2,id);
    assert.equal(new Set(items).size,items.length,id);
    for(const key of items){
      const template=catalog.get(key);
      assert.ok(templates.has(template) && motionMedia(template),id+' / '+key);
    }
  }
});

test('the viral overview matches its sections and curated projects stay discoverable',()=>{
  const overview=['recast','trending','effects'].flatMap(id=>groups.get(id));
  assert.deepEqual(groups.get('viral'),overview);
  const keys=new Set(collectionGuide.flatMap(g=>g.items));
  assert.ok([...keys].filter(k=>k.startsWith('project:')).length>=192);
  assert.ok([...keys].filter(k=>k.startsWith('brief:')).length>=57);
  assert.equal(groups.get('try-on-photo')[0],'brief:fitting');
  assert.equal(groups.get('image-sets')[0],'brief:listing');
  assert.equal(groups.get('photography')[0],'brief:catalogue');
});
