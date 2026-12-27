import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, original, prompt, generate } from './helpers/createArrivalHarness.mjs';

const fallback = { ...original, modality: 'text-to-video', takesPrompt: true };
const live = {
  ...fallback, audioOptions: [true, false], presentation: { audioIncluded: true },
  resolutionTiers: { base: '720p', options: [{ id: '720p', multiplier: 1 }, { id: '1080p', multiplier: 2 }] },
};

async function submit(model, settings) {
  const h = harness({ preset: '', model: model.id, ...settings }, {
    loading: true, models: [fallback], fetchedPreset: null,
  });
  try {
    await h.settle();
    h.catalogReady([model]);
    const form = await h.settle();
    prompt(form).props.onChange({ target: { value: 'A train leaves the station.' } });
    const tree = await h.settle();
    await generate(tree).props.onClick();
    assert.equal(h.requests.length, 1);
    return h.requests[0].inputs;
  } finally { h.close(); }
}

test('Create keeps the requested native size and sound when the live catalogue arrives later', async () => {
  const inputs = await submit(live, { resolution: '1080p', sound: 'off', duration: '10s', aspect: '9:16' });
  assert.equal(inputs.resolution, '1080p');
  assert.equal(inputs.audio_enabled, false);
  assert.equal(inputs.duration_seconds, 10);
  assert.equal(inputs.aspect_ratio, '9:16');
});

test('Create honours a direct 4K image link without adding video controls', async () => {
  const image = { ...fallback, kind: 'image', modality: 'text-to-image', durations: [],
    resolutionTiers: { base: '1440p', options: [{ id: '1440p', multiplier: 1 }, { id: '4k', multiplier: 1.25 }] } };
  const inputs = await submit(image, { resolution: '4k', sound: 'on' });
  assert.equal(inputs.resolution, '4k');
  assert.equal(inputs.audio_enabled, undefined);
});

test('a link cannot enable sizes or sound controls absent from the live offer', async () => {
  const inputs = await submit({ ...live, audioOptions: [true] }, { resolution: '4k', sound: 'off' });
  assert.equal(inputs.resolution, undefined);
  assert.equal(inputs.audio_enabled, undefined);
});
