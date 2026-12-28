import test from 'node:test';
import assert from 'node:assert/strict';
import { elements } from '../app/veyrnox/_lib/motionPlans.mjs';
import { matchingReferences, maxReferences, readReferences, referenceKey,
  selectedReference } from '../app/veyrnox/_lib/referenceElements.mjs';

const id='f6bcd42b-22a3-4aee-b7f6-472193955305';
const other='108f4abb-89c4-4c54-9849-23f10cf9edde';
const record={id,name:'Studio mug',category:'productDetail'};
const file={url:'https://example.test/media?token=temporary',mime_type:'image/jpeg'};

test('visual shortcuts stay separate by account and brand, and require an account',()=>{
  assert.equal(referenceKey(null,''),null);
  assert.equal(referenceKey('',id),null);
  assert.equal(referenceKey(id,'brand:other'),null);
  const keys=[referenceKey(id,''),referenceKey(other,''),referenceKey(id,other),referenceKey(other,id)];
  assert(keys.every(Boolean));
  assert.equal(new Set(keys).size,keys.length);
});

test('saved shortcuts contain only an image ID, type and chosen name',()=>{
  const rows=readReferences([{...record,...file,owner:other,originalFilename:'private-file',prompt:'private prompt'}]);
  assert.deepEqual(rows,[record]);
  assert(!JSON.stringify(rows).includes('temporary'));
  for(const invalid of [{name:''},{name:file.url},{name:'abc\n123'},{name:'x'.repeat(61)},
    {category:'__proto__'},{id:'../outside'},{id:null},{category:null}]){
    assert.equal(readReferences([{...record,...invalid}]),null);
  }
  assert.equal(readReferences([record,{...record,name:'STUDIO MUG',id:other}]),null);
  const full=Array.from({length:maxReferences},(_,i)=>({...record,name:'Mug '+i}));
  assert.deepEqual(readReferences(full),full);
  assert.equal(readReferences([...full,record]),null);
});

test('all six visual types support named recall, grouped browsing and search by category',()=>{
  const rows=elements.map(category=>({...record,name:category+' example',category}));
  const labels=Object.fromEntries(elements.map(id=>[id,id==='talentDetail'?'Presenters and influencers':id]));
  assert.deepEqual(readReferences(rows),rows);
  for(const row of rows){
    assert.deepEqual(matchingReferences(rows,row.category,'',labels),[row]);
    assert.deepEqual(matchingReferences(rows,'','@'+row.name.toUpperCase(),labels),[row]);
  }
  assert.equal(matchingReferences(rows,'','@Example influencer',labels)[0].category,'talentDetail');
  assert.equal(matchingReferences(rows,'place','influencer',labels).length,0);
});

test('reopening requires a current HTTPS image response for the stored job',()=>{
  const current=selectedReference(record,file);
  assert.deepEqual(current,{id,label:record.name,url:file.url,mimeType:'image/jpeg'});
  for(const invalid of [null,{...file,mime_type:'video/mp4'},{...file,mime_type:'image/svg+xml'},
    {...file,url:'data:image/png,abc'},{...file,url:'https://user:secret@example.test/file'}, {...file,url:''}]){
    assert.equal(selectedReference(record,invalid),null);
  }
  assert.equal(selectedReference({...record,id:'not-an-id'},file),null);
});
