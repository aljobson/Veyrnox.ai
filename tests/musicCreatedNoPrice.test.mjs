import test from 'node:test';
import assert from 'node:assert/strict';
import * as decisions from '../app/veyrnox/_components/music/musicAutoQuote.js';
import { musicHookHarness, loadMusic } from './helpers/musicCreateHookHarness.mjs';

// UAT 2026-12-21 C-5: after a song was created, Make a Song showed "No price yet" and a failed-price line, because the
// spent quote is cleared and the button read "price checked, no quote" as a failed price check.
const base = 'app/veyrnox/_components/music/';

function autoQuote(confirmResult) {
  const before = globalThis.window;
  globalThis.window = { setTimeout: () => 0, clearTimeout() {} };
  const h = musicHookHarness();
  const session = {
    busy: '', signedIn: true, entitlements: { available: true }, reconciled: 0, accountMatches: true,
    quote: { quote_id: 'q1', total_credits: 18, affordable: true, expires_at: new Date(Date.now() + 60_000).toISOString() },
    quoteRevisionNow: () => 1, reviewQuote: async () => null,
    confirmQuote: async () => { session.quote = null; return confirmResult; },
  };
  const { useMusicAutoQuote } = loadMusic(`${base}useMusicAutoQuote.js`, {
    react: h.hooks, './musicAutoQuote': decisions, './MusicCreateSession': { useMusicCreateSession: () => session },
  });
  const request = { prompt: 'Harbour song' };
  const render = () => h.render(() => useMusicAutoQuote({ request, ready: true, review: async () => null, context: {} }));
  return { render, restore: () => { globalThis.window = before; } };
}

test('a successful create marks the exact request used; a failed one does not', async () => {
  for (const [result, used] of [[{ generation_id: 'g1' }, true], [null, false]]) {
    const { render, restore } = autoQuote(result);
    try {
      await render().press();
      assert.equal(render().alreadyUsed, used, `confirm result ${JSON.stringify(result)}`);
    } finally { restore(); }
  }
});

function action(hook) {
  const { MusicCreateAction } = loadMusic(`${base}MusicCreateAction.jsx`, {
    '../../../../components/I18nProvider': { useI18n: () => ({ t: key => key, locale: 'en' }) },
    './MusicCreateSession': { useMusicCreateSession: () => ({ entitlements: { available: true }, signedIn: true, quote: null, busy: '' }) },
    '../HardPaywallFlag': { usePaidPress: () => (_, send) => send },
    './useMusicAutoQuote': { useMusicAutoQuote: () => ({ press() {}, ...hook }) },
    './musicCreateCopy': { sunoError: () => '' },
    '../../../../lib/i18n/translate.mjs': { pluralKey: () => 'credits' },
  });
  return MusicCreateAction({ hasSharedSlot: true, ready: true, request: { model_id: 'ace-step-1.5' } });
}
const flat = (tree) => Array.isArray(tree) ? tree.flatMap(flat)
  : tree && typeof tree === 'object' ? [tree, ...flat(tree.props?.children)] : [];
const button = (tree) => flat(tree).find(node => node.props && 'creditsText' in node.props);
const strings = (tree) => JSON.stringify(tree);

test('after a create, the button says the song was created, not "No price yet"', () => {
  const created = action({ attempted: true, alreadyUsed: true });
  assert.notEqual(button(created).props.creditsText, 'app.b90.noPrice');
  assert.equal(button(created).props.label, 'app.b90.create', 'not stuck on "Checking price"');
  assert.equal(button(created).props.disabled, true, 'the same request cannot be paid twice');
  assert.match(strings(created), /app\.music\.suno\.alreadyCreated/);
  assert.doesNotMatch(strings(created), /app\.b90\.failed/);
});

test('a price check that really failed still says "No price yet" and offers a retry', () => {
  const failed = action({ attempted: true, alreadyUsed: false });
  assert.equal(button(failed).props.creditsText, 'app.b90.noPrice');
  assert.match(strings(failed), /app\.b90\.failed/);
});
