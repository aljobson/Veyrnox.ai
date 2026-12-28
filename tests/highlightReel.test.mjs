import test from 'node:test';
import assert from 'node:assert/strict';
import { canAppendMoment, exportReel, planReel, reelSrt } from '../app/veyrnox/_lib/highlightReel.mjs';

const clips = [{from:9, to:15}, {from:0, to:6}];

test('selected order is preserved and each cue is clipped at its new cut', () => {
  const reel = planReel(15, clips, [
    {start:1, end:7, text:'Early'}, {start:8, end:14, text:'Late'},
  ]);
  assert.deepEqual(reel.clips, [{in:270, start:0, len:180}, {in:0, start:180, len:180}]);
  assert.equal(reel.seconds,12);
  assert.equal(reelSrt(reel), '1\n00:00:00,000 --> 00:00:05,000\nLate\n\n2\n00:00:07,000 --> 00:00:12,000\nEarly\n');
});

test('trim points and captions use the same frame clock, including fractional joins', () => {
  const cuts = [{from:0.02,to:6.03},{from:6.03,to:12.08}];
  const reel = planReel(13, cuts, [{start:0,end:13,text:'Continuous'}]);
  assert.equal(reel.clips[0].in,1);
  assert.equal(reel.captions[0].end,reel.captions[1].start);
  assert.equal(reel.captions[1].end,Math.round(reel.seconds*1000)/1000);
  assert.equal(planReel(7200,[{from:7194,to:7200}]).seconds,6);
});

test('overlapping selections can reuse captions while preserving SRT numbering', () => {
  const cues = Array.from({length:80}, (_,i)=>({start:1+i/10, end:1.05+i/10, text:'Word'}));
  const reel = planReel(20,[{from:0,to:15},{from:1,to:16}],cues);
  assert.equal(reel.captions.length,160);
  assert.match(reelSrt(reel),/\n160\n00:00:22,900 --> 00:00:22,950/);
});

test('duplicates, excessive length and malformed boundaries are rejected before export', async () => {
  for (const trim of [{from:-1,to:6},{from:5,to:5},{from:0,to:61},{from:99,to:101},
    {from:0,to:Infinity},{from:NaN,to:6},{from:9.001,to:15}]) {
    assert.equal(canAppendMoment(100,clips,trim),false);
  }
  const full = [0,60,120].map(from=>({from,to:from+60}));
  assert.equal(planReel(360,full).seconds,180);
  assert.equal(canAppendMoment(360,full,{from:180,to:186}),false);
  assert.equal(canAppendMoment(100,Array.from({length:6},(_,i)=>({from:i,to:i+6})),clips[0]),false);
  assert.throws(()=>planReel(7201,clips),/range/);
  const ctrl = new AbortController();
  const media = {file:{size:10},duration:20};
  await assert.rejects(exportReel(media,[clips[0]],true,ctrl.signal),/range/);
  ctrl.abort();
  await assert.rejects(exportReel(media,clips,true,ctrl.signal),{name:'AbortError'});
});
