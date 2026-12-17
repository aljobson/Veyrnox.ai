import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as client from '../lib/seedance25Client.mjs';
import * as locales from '../lib/i18n/locales.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { publicMessagesFor } from '../lib/i18n/publicMessages.mjs';
import { harness, find, generate, prompt, why, original, other } from './helpers/createArrivalHarness.mjs';
import { fallbackCapabilitiesFor } from '../lib/fallbackModelCapabilities.js';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';

// PROMPT-LIMIT-DYNAMIC-01: every prompt box shows used / limit for the chosen model, and an over-long prompt is kept
// whole, named and blocked, never cut.
const LOCALES = ['en', 'es', 'pt', 'zh', 'hi', 'fr', 'de', 'ja', 'ru', 'ko', 'ar'];
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { PromptCount, PromptOver, promptUse } = hookHarness().load('app/veyrnox/_components/PromptCount.js', {
  '../../../lib/i18n/locales.mjs': locales,
  '../../../lib/generationPromptLimits.js': { GENERATION_PROMPT_MAX: 30000 },
});
const text = tree => nodes(tree).flatMap(node => [node.props?.children].flat(Infinity).filter(child => ['string', 'number'].includes(typeof child))).join(' ');
const english = translator('en', await publicMessagesFor('en'));

test('the count names the used characters and the limit, for sight and for a screen reader', () => {
  const tree = PromptCount({ t: english, locale: 'en', id: 'box-count', used: 1234, max: 3500 });
  assert.equal(tree.props.id, 'box-count');
  assert.match(text(tree), /1,234 \/ 3,500/);
  assert.match(text(tree), /1,234 of 3,500 characters used/);
  assert.ok(nodes(tree).some(node => node.props?.['aria-hidden'] === 'true'), 'the bare numbers are not read twice');
  assert.doesNotMatch(tree.props.className, /danger/);
  assert.match(PromptCount({ t: english, locale: 'en', used: 3501, max: 3500 }).props.className, /text-vx-danger/);
});

test('the over-limit message says how far over, and is absent at the limit', () => {
  assert.equal(PromptOver({ t: english, locale: 'en', used: 3500, max: 3500 }), null);
  const tree = PromptOver({ t: english, locale: 'en', used: 4750, max: 3500 });
  assert.match(text(tree), /3,500/);
  assert.match(text(tree), /1,250/);
  assert.match(text(tree), /to create/);
});

const spoken = tree => nodes(tree).filter(node => node.props?.role === 'alert').map(text);
test('a screen reader hears the limit being crossed once, not every character after it', () => {
  const at = (used, max = 3500) => PromptOver({ t: english, locale: 'en', used, max });
  assert.equal(at(3501).props.role, undefined, 'the line that changes as you type is not a live region');
  assert.deepEqual(spoken(at(3501)), ['Over the 3,500-character limit. Shorten it to create.']);
  assert.deepEqual(spoken(at(3502)), spoken(at(3501)), 'the spoken words stay the same while typing on');
  assert.notEqual(text(at(3502)), text(at(3501)), 'the visible words still count up');
  assert.notDeepEqual(spoken(at(3501, 2000)), spoken(at(3501)), 'another limit is news');
});

test('every language has its own count and over-limit words', async () => {
  for (const locale of LOCALES) {
    const t = translator(locale, await publicMessagesFor(locale));
    const used = text(PromptCount({ t, locale, used: 1234, max: 3500 })), over = text(PromptOver({ t, locale, used: 4750, max: 3500 }));
    const number = value => Number(value).toLocaleString(locales.localeTag(locale));
    for (const value of [number(1234), number(3500)]) assert.ok(used.includes(value), `${locale}: ${used}`);
    for (const value of [number(1250), number(3500)]) assert.ok(over.includes(value), `${locale}: ${over}`);
    const [crossed] = spoken(PromptOver({ t, locale, used: 4750, max: 3500 }));
    assert.ok(crossed.includes(number(3500)) && !crossed.includes(number(1250)), `${locale}: ${crossed}`);
    assert.doesNotMatch(used + over, /[{}]|public\./, locale);
    if (locale !== 'en') assert.notEqual(over, text(PromptOver({ t: english, locale: 'en', used: 4750, max: 3500 })), locale);
  }
});

test('the length counted is the length that is sent: trimmed, against the chosen model', () => {
  assert.deepEqual(promptUse('  abc \n', { promptMax: 2 }), { used: 3, max: 2, over: true });
  assert.deepEqual(promptUse('abc', null), { used: 3, max: 30000, over: false });
});

test('Create: a model with a smaller limit keeps the words and blocks; switching back clears it', async () => {
  const small = { ...other, promptMax: 3500 }, wide = { ...original, promptMax: 30000 };
  const words = 'x'.repeat(4000);
  const h = harness({ model: wide.id }, { fetchedPreset: null, models: [wide, small] });
  const pick = (tree, id) => find(tree, node => node.props?.['data-model-id'] === id).props.onClick();
  try {
    prompt(await h.settle()).props.onChange({ target: { value: words } });
    let tree = await h.settle();
    assert.equal(generate(tree).props.disabled, false);
    pick(tree, small.id);
    tree = await h.settle();
    assert.equal(prompt(tree).props.value, words, 'no text is cut');
    assert.equal(prompt(tree).props['aria-invalid'], true);
    assert.equal(generate(tree).props.disabled, true);
    assert.match(why(tree), /PromptCount\.over/);
    assert.match(why(tree), /PromptCount\.crossed/);
    await generate(tree).props.onClick();
    assert.equal(h.requests.length, 0);
    pick(tree, wide.id);
    tree = await h.settle();
    assert.equal(prompt(tree).props.value, words);
    assert.equal(generate(tree).props.disabled, false);
    assert.doesNotMatch(why(tree) || '', /PromptCount\.over/);
  } finally { h.close(); }
});

test('Seedance edit and extend never cut the words, and block an over-long prompt', async () => {
  const h = hookHarness();
  const { Seedance25Actions } = h.load('app/veyrnox/_components/Seedance25Actions.js', {
    '../../../components/I18nProvider': { useI18n: () => ({ t: key => key, locale: 'en' }) },
    '../../../lib/seedance25Client.mjs': client,
    '../_lib/gateway': { gatewayFetch: () => assert.fail('an over-long prompt asks for no price'), makeIdempotencyKey: () => 'key', notifyBalanceChanged() {} },
    '../../lib/authClient': { getSession: () => ({ user: { id: 'owner' } }) },
    './PromptCount': { PromptCount, PromptOver, promptUse },
  });
  const models = [{ id: 'seedance-2.5-edit', credits: 76, promptMax: 100, media: { video: { required: true, maxFiles: 1 } } }];
  const render = () => h.render(Seedance25Actions, { models, assetId: 'asset' });
  nodes(render()).find(node => node.type === 'button').props.onClick();
  const box = () => nodes(render()).find(node => node.type === 'textarea');
  assert.equal(box().props.maxLength, undefined);
  box().props.onChange({ target: { value: 'x'.repeat(101) } });
  assert.equal(box().props.value.length, 101);
  assert.equal(box().props['aria-invalid'], true);
  const quote = () => nodes(render()).find(node => node.type === 'button' && node.props.children === 'app.seedance25.quote');
  assert.equal(quote().props.disabled, true);
  box().props.onChange({ target: { value: 'x'.repeat(100) } });
  assert.equal(quote().props.disabled, false);
  h.dispose();
});

test('every prompt box that has a model shows the shared count and links it to the text field', () => {
  for (const [path, id] of [
    ['app/veyrnox/app/create/CreateForm.js', 'create-prompt-count'],
    ['app/veyrnox/_components/PriceSlip.js', 'slip-prompt-count'],
    ['app/veyrnox/_components/SignedOutCreate.js', 'signed-out-prompt-count'],
    ['app/veyrnox/_components/chat/MediaComposer.js', 'chat-media-prompt-count'],
    ['app/veyrnox/_components/editor/GenerationPanel.js', 'editor-prompt-count'],
    ['app/veyrnox/_components/TemplateRecipe.js', 'template-prompt-count'],
    ['app/veyrnox/_components/Seedance25Actions.js', 'seedance-prompt-count'],
  ]) {
    const source = read(path);
    assert.match(source, /<PromptCount /, path);
    assert.ok(source.includes(`aria-describedby="${id}"`) || source.includes(`: '${id}'`), `${path} links the field to its count`);
    assert.ok(source.includes(`id="${id}"`), path);
    assert.match(source, /aria-invalid=/, path);
    assert.doesNotMatch(source, /maxLength=\{(?:30000|promptLimit|GENERATION_PROMPT_MAX)\}/, path);
  }
});

test('the landing page hands each model\'s own limit to its prompt box, live and offline', async () => {
  const source = read('app/veyrnox/page.js');
  const body = source.slice(source.indexOf('async function loadCatalog()'), source.indexOf('export default async function'));
  const load = readPublicCatalog => new Function('readPublicCatalog', 'MODELS_FALLBACK', 'kindOf', 'isShelfModel', 'fallbackCapabilitiesFor', `${body}; return loadCatalog();`)(
    readPublicCatalog, [{ id: 'veo-3.1-lite-kie' }, { id: 'ace-step', staged: true }], () => 'video', () => true, fallbackCapabilitiesFor);
  const live = await load(async () => [{ id: 'm', modality: 'text-to-video', capabilities: { inputs: { prompt: { max: 777 } } } }]);
  assert.equal(live[0].promptMax, 777);
  const offline = await load(async () => []);
  assert.deepEqual(offline.map(model => [model.id, model.promptMax]), [['veo-3.1-lite-kie', 3500]]);
});
