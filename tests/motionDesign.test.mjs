import test from 'node:test';
import assert from 'node:assert/strict';
import { designs, designBrief } from '../app/veyrnox/_lib/designFormats.mjs';
import { buildReminder, motionLink } from '../app/veyrnox/_lib/motionReminder.mjs';
import { discoveryCopy } from '../lib/i18n/messages/motion/workshop.mjs';

test('calendar exports escape user-facing text and keep the template deep link intact',()=>{
  const description='Day '.repeat(14)+'移動'.repeat(15)+' https://veyrnox.ai'+motionLink('shop');
  const event=buildReminder({title:'Studio, launch',description,eventDay:'2027-01-05',now:new Date(2026,11,2)});
  assert.ok(event.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  assert.ok(event.replaceAll('\r\n ','').includes(description));
  assert.ok(event.includes('SUMMARY:Studio\\, launch'));
  assert.match(event,/DTSTART;VALUE=DATE:20261229/);
  assert.match(event,/DTEND;VALUE=DATE:20261230/);
  assert.match(buildReminder({title:'Sale', description:'',eventDay:'2027-01-05',now:new Date(2027,0,2)}),/DTSTART;VALUE=DATE:20270105/);
  for(const key of ['shop','viral','presenter','business','marketing','design','season'])assert.ok(discoveryCopy['goal.'+key]);
});

test('every design has a distinct free format and a text-only image brief',()=>{
  assert.equal(new Set(designs.map(d=>d.id)).size,34);
  for(const d of designs) {
    assert.ok(d.w>=1000 && d.h>=320);
    const draft=designBrief(d,'An open studio','Bring friends','#123456');
    assert.deepEqual(Object.keys(draft).sort(),['aspect','prompt']);
    assert.match(draft.prompt,/An open studio/);
    assert.match(draft.prompt,/Bring friends/);
    assert.match(draft.prompt,/#123456/);
    assert.ok(['16:9','1:1','4:5','4:3','2:3'].includes(draft.aspect));
  }
});
