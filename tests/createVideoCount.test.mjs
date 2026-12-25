import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, find, generate, prompt, original, control } from './helpers/createArrivalHarness.mjs';
import { imageCount } from '../app/veyrnox/_lib/imageBatch.js';
import { payableAfterSwitch, videoOutputs, takesVideoCount } from '../app/veyrnox/_lib/createSwitchPrice.js';

const video = { ...original, modality:'text-to-video', takesPrompt:true };
test('only an explicit clip count can multiply a guided video order', () => {
  assert.equal(imageCount(video,4),1);
  assert.equal(videoOutputs(video,4),4);
  for (const count of [null, '4', -1, 0, 1.5, 5, NaN]) assert.equal(videoOutputs(video,count),1);
  for (const flag of ['takesTopic','takesVoice','isSpeech','takesPlan','isEdit','swap','premium','gated']) {
    assert.equal(takesVideoCount({ ...video,[flag]:true }),false,flag);
  }
  assert.equal(videoOutputs({ ...video, modality:'image-to-video' },3),3);
  assert.equal(videoOutputs({ ...video, kind:'image' },3),1);
  assert.equal(videoOutputs({ ...video, kind:'audio' },3),1);
  assert.equal(payableAfterSwitch(video,{ seconds:5,count:4 }),17);
  assert.equal(payableAfterSwitch(video,{ seconds:5,count:4,videoCount:3,freeMap:{ [video.id]:1 } }),34);
});

test('Create changes the quote for four videos and allocates one free slot before sending',async () => {
  const h = harness({ preset:'', model:video.id },{ fetchedPreset:null, models:[video], freeMap:{ [video.id]:1 } });
  try {
    let tree = await h.settle();
    prompt(tree).props.onChange({ target:{ value:'Sun on a green hill' } });
    tree = await h.settle();
    assert.ok(!control(tree,'count'));
    const quantity = find(tree,n=>n.props?.icon==='gridFour' && n.props?.options?.length===4);
    assert.ok(quantity);
    assert.equal(quantity.props['aria-label'],'Videos');
    assert.equal(quantity.props.value,1);
    quantity.props.onChange(4);
    tree = await h.settle();
    assert.equal(find(tree,n=>n.props?.['data-testid']==='video-batch-size').props.children,'Video batch · 4 outputs');
    assert.equal(generate(tree).props.amount,51);
    assert.equal(h.requests.length,0);
    await generate(tree).props.onClick();
    await h.settle();
    assert.deepEqual(h.requests.map(x=>x.max_charge_credits),[0,video.credits,video.credits,video.credits]);
    assert.ok(h.requests.every(x=>x.model_id===video.id && x.inputs.duration_seconds===5));
  } finally { h.close(); }
});
