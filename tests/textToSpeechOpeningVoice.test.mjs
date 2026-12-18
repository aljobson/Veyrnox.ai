import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { speechContractFor } from '../lib/speechInputs.js';
import { fixture } from './helpers/publicSiteRender.mjs';

const PAGE = 'app/veyrnox/app/text-to-speech/TextToSpeechStudioClient.js';
const CODE = 'inputs_invalid:tts_voice';
const source = readFileSync(new URL(`../${PAGE}`, import.meta.url), 'utf8');

// Only what a person adds is filled in here: a script, a loaded balance, and (for
// the refusal) the error. The opening model and voice are the page's own.
function seeded(pairs) {
  return pairs.reduce((text, [from, to]) => {
    assert.equal(text.split(from).length, 2, `the page still has exactly one ${from}`);
    return text.replace(from, to);
  }, source);
}

async function openPage({ locale = 'en', error, live = true } = {}) {
  const sent = [];
  let press;
  const models = ['qwen3-tts', 'minimax-speech-2.6-hd'].map((id) => ({ id, name: id, isSpeech: true, gated: false, credits: 3 }));
  const gateway = {
    GatewayError: class GatewayError extends Error {},
    makeIdempotencyKey: () => 'key',
    notifyBalanceChanged() {},
    gatewayFetch: async (path, options) => { sent.push({ path, body: JSON.parse(options.body) }); return { job_id: 'job' }; },
  };
  const page = fixture(locale, '/app/text-to-speech', {
    messages: await appMessagesFor(locale),
    sourceOverrides: {
      [PAGE]: seeded([
        ["[script, setScript] = useState('')", "[script, setScript] = useState('Hello there')"],
        ['[balance, setBalance] = useState(null)', '[balance, setBalance] = useState(100)'],
        ...(error ? [['[error, setError] = useState(null)', `[error, setError] = useState({ code: '${error}' })`]] : []),
      ]),
    },
    moduleMocks: {
      '../../_lib/useCatalog': { useCatalog: () => ({ models, loading: false, live }) },
      '../../_lib/gateway': gateway,
      '../../_lib/jobHistory': { pushJobHistory() {} },
      '../../_lib/useStudioJobs': { useStudioJobs: () => ({ jobs: [], generating: false, startJobs() {}, addJob() {}, clearJobs() {} }) },
      '../../_lib/useVeyErrorMood': { __esModule: true, default() {} },
      '../../_components/create/CreatePageLayout': { CreatePageLayout: ({ children }) => children },
      '../../_components/create/ControlPopover': { ControlPopover: ({ icon, value, children }) => React.createElement('div', { 'data-chip': icon, 'data-value': value }, icon === 'microphone' ? children : null) },
      '../../_components/HardPaywallFlag': { usePaidPress: () => (_, send) => send },
      '../../_components/create/PricedCreateButton': { PricedCreateButton: ({ onPress, disabled }) => { press = onPress; return React.createElement('button', { disabled }); } },
    },
  });
  const html = page.render(React.createElement(page.load(PAGE).default));
  return { html, sent, press: () => press() };
}

test('Text to Speech opens on a voice its model accepts, and the menu shows the voice that is sent', async () => {
  const { html, sent, press } = await openPage();
  await press();
  assert.equal(sent.length, 1);
  const { model_id: model, inputs } = sent[0].body;
  const contract = speechContractFor(model);
  assert.ok(contract.rules.tts_voice.values.includes(inputs.tts_voice), `${model} refuses ${inputs.tts_voice}`);

  const [, selected] = html.match(/<option value="([^"]*)" selected="">/) || [];
  assert.equal(selected, inputs.tts_voice, 'the menu names the voice that is sent');
  const [, chip] = html.match(/data-chip="microphone" data-value="([^"]*)"/) || [];
  assert.equal(chip, contract.voices.find((voice) => voice.id === inputs.tts_voice).label, 'the closed control names it too');
});

test('a refused voice gives its own reason in every language', async () => {
  const english = (await appMessagesFor('en'))[`app.create.error.${CODE}`];
  assert.match(english, /Nothing was charged\.$/);
  for (const { code } of LOCALES) {
    const reason = (await appMessagesFor(code))[`app.create.error.${CODE}`];
    assert.ok(reason, code);
    if (code !== 'en') assert.notEqual(reason, english, code);
    const { html } = await openPage({ locale: code, error: CODE });
    assert.ok(html.includes(reason), `${code}: the page shows the reason`);
  }
});

test('a fallback voice list does not authorise paid speech', async () => {
  const { html, sent } = await openPage({ live: false });
  assert.match(html, /<button disabled=""><\/button>/);
  assert.match(html, /The price did not load/);
  assert.equal(sent.length, 0);
});
