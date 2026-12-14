// Create: a refused file's message goes when the files, model or frame change, and the side column keeps room for its card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness, generate, prompt, sourcePickers, find, original } from './helpers/createArrivalHarness.mjs';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';

const picture = { ...original, id: 'picture-edit', name: 'Picture edit', kind: 'image', modality: 'image-to-image', durations: [], media: { image: { required: true } } };
const file = name => new File(['x'], `${name}.png`, { type: 'image/png' });
const notice = tree => (JSON.stringify(find(tree, node => node.props?.id === 'vx-generate-why') ?? null).match(/"role":"alert"|app\.[\w.]+/g) ?? []).join(' ');

async function refused(code) {
  const h = harness({ preset: '', model: picture.id }, { fetchedPreset: null, models: [picture], upload: async () => { throw Object.assign(new Error(code), { code }); } });
  let tree = await h.settle();
  prompt(tree).props.onChange({ target: { value: 'A blue bird' } });
  sourcePickers(tree).props.onPick('image', file('one'));
  tree = await h.settle();
  const ready = notice(tree);
  generate(tree).props.onClick();
  tree = await h.settle();
  assert.notEqual(notice(tree), ready, 'the refusal is on the screen');
  return { h, tree, ready };
}

test('choosing another file clears the old refusal; another prompt does not', async () => {
  const { h, tree, ready } = await refused('source_reattach_required');
  try {
    prompt(tree).props.onChange({ target: { value: 'A red bird' } });
    let after = await h.settle();
    assert.equal(notice(after), notice(tree), 'the same file is still in the form');
    sourcePickers(after).props.onPick('image', file('two'));
    after = await h.settle();
    assert.equal(notice(after), ready);
    generate(after).props.onClick();
    assert.equal(notice(await h.settle()), notice(tree), 'a new press can refuse the new file again');
  } finally { h.close(); }
});

test('a message that is not about the file stays when the file changes', async () => {
  const { h, tree } = await refused('anything else');
  try {
    sourcePickers(tree).props.onPick('image', file('two'));
    assert.equal(notice(await h.settle()), notice(tree));
  } finally { h.close(); }
});

test('only refusals about the files are cleared, and never a note about jobs that did start', () => {
  const { isFileRefusal } = fixture('en', '/app/create', {}).load('app/veyrnox/app/create/createErrors.js');
  for (const code of ['source_resolution_out_of_range', 'sources_too_large', 'references_invalid', 'upload_unreadable', 'lipsync_audio_exceeds_video']) assert.equal(isFileRefusal({ code }), true, code);
  for (const code of ['rate_limited', 'insufficient_balance', 'outcome_unknown', 'price_changed', 'poll_unreachable', 'provider_moderation']) assert.equal(isFileRefusal({ code }), false, code);
  assert.equal(isFileRefusal({ code: 'source_not_found', note: 'One of three was sent.' }), false);
  assert.equal(isFileRefusal(null), false);
});

test('next to the form, the side column is never squeezed below the width its card needs', () => {
  const { load, render } = fixture('en', '/app/create', {});
  const { CreateShell } = load('app/veyrnox/_components/create/CreateShell.js');
  const html = render(React.createElement(CreateShell, { title: 'Create', form: 'form', results: 'results', balance: 0, locale: 'en' }));
  assert.match(html, /lg:grid-cols-\[minmax\(0,560px\)_minmax\(18rem,1fr\)\]/);
});

test('the first-goal buttons go one under the other when two long words do not fit side by side, and never more than two in a row', () => {
  const card = readFileSync(new URL('../app/veyrnox/_components/FirstGoalCard.js', import.meta.url), 'utf8');
  assert.match(card, /grid-cols-\[repeat\(auto-fit,minmax\(min\(100%,max\(9rem,calc\(50%-0\.25rem\)\)\),1fr\)\)\] gap-2" role="group"/);
});
