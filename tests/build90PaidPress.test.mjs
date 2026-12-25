import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runPaidPress } from '../app/veyrnox/_lib/paywallPrompt.mjs';
import { stageSong, takeSong, changeSongAccount, cancelSongHandoff, PUBLIC_SONG } from '../app/lib/songHandoff.mjs';

const callers = [
  'app/create/CreateAction.js', 'app/create/CreateStatus.js', 'app/video-agent/page.js',
  'app/text-to-speech/TextToSpeechStudioClient.js', 'app/dialogue/DialogueStudioClient.js',
  'app/performance/PerformanceStudioClient.js',
  ...['EditSheet', 'EditSheet', 'CatalogTemplateRun', 'TemplateGenerate', 'SwapComposer',
    'editor/GenerationPanel', 'DubbingLocalePlanner', 'VoiceCloneStudio', 'chat/MediaComposer',
    'chat/MediaComposer'].map(name => `_components/${name}.js`),
  ...['MusicCreateAction', 'video/VideoReceipt', 'beat/BeatAiActionSheet', 'beat/BeatMagicBar',
    ...['AddSection','Cover','Extend','Remix','ReplaceSection','Stem','TargetStem','TrackAdd'].map(name => `Music${name}Dialog`),
  ].map(name => `_components/music/${name}.jsx`),
];

// Exercise the actual price and balance expressions used by each control,
// including the second press in Library and the two chat media modes.
for (const [index, path] of callers.entries()) {
  const offset = index - callers.indexOf(path);
  test(`${path} paid control ${offset + 1} checks access before sending`, () => {
    const source = readFileSync(new URL('../app/veyrnox/' + path, import.meta.url), 'utf8');
    assert.match(source, /const guard = usePaidPress\(\)/);
    const args = [...source.matchAll(/guard\((\{[^}]+\}), /g)][offset]?.[1];
    assert.ok(args);
    for (const enabled of [true, false]) {
      for (const balance of [0, 2, 5]) {
        const quote = path.includes('GenerationPanel') ? 5 : { balance, affordable: balance >= 5, total_credits: 5, totalCredits: 5, payable: 5 };
        const fields = { balance, quote, insufficient: balance < 5, poor: balance < 5, planRequired: false,
          kind: 'image', keepIdea: null, draftRecovery: {}, free: false, cost: 5, credits: 5, payable: 5,
          speechCredits: 5, totalCredits: 5, model: { credits: 5 }, offer: { credits: 5 }, plan: { credits: 5 }, g: { balance, quote } };
        const options = Function(...Object.keys(fields), 'return (' + args + ')')(...Object.values(fields));
        if (path.endsWith('EditSheet.js')) assert.equal(options.kind, 'editing');
        assert.equal(options.price, 5);
        assert.equal(options.balance, balance);
        const calls = [];
        runPaidPress({ ...options, state: balance ? 'open' : 'locked' },
          reason => calls.push(reason), () => calls.push('send'));
        assert.deepEqual(calls, [balance === 5 ? 'send' : !balance ? 'plans' : 'credits']);
      }
    }
    if (/DialogueStudio|PerformanceStudio/.test(path)) {
      assert.doesNotMatch(source.match(/const blocked = ([^;]+)/)[1], /shortfall|insufficient|balance\s*</i);
    }
  });
}

test('a public song belongs only to the initiating account or current sign-in', t => {
  const records = new Map();
  const previous = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: k => records.get(k), setItem: (k,v) => records.set(k,v), removeItem: k => records.delete(k) };
  t.after(() => { cancelSongHandoff(); globalThis.sessionStorage = previous; });
  stageSong('anonymous');
  assert.equal(records.size, 0);
  changeSongAccount('other');
  assert.equal(takeSong('other').savedPrompt, undefined);
  stageSong('dismissed');
  cancelSongHandoff();
  changeSongAccount('other', true);
  assert.equal(takeSong('other').savedPrompt, undefined);
  stageSong('mine');
  changeSongAccount('one', true);
  assert.equal(takeSong('one').savedPrompt, 'mine');
  assert.equal(takeSong('one').savedPrompt, undefined);
  stageSong('private', 'one');
  assert.equal(takeSong('two').savedPrompt, undefined);
  for (const id of [null, 'two']) {
    stageSong('private', 'one');
    records.set('vx:offer-song', JSON.stringify({ userId: 'one', at: Date.now() }));
    changeSongAccount(id);
    assert.equal(records.size, 0);
  }
  // The same words that come back keep the song's title; other words are another song.
  for (const [prompt, kept] of [['a slow waltz', 'Dusk'], ['a fast waltz', undefined]]) {
    stageSong(prompt, 'one');
    records.set('vx:offer-song', JSON.stringify({ userId: 'one', description: ' a slow waltz ', title: 'Dusk', at: Date.now() }));
    const taken = takeSong('one');
    assert.equal(taken.idea?.title, kept);
    assert.equal(taken.savedPrompt, kept ? undefined : prompt);
  }
  records.set(PUBLIC_SONG, JSON.stringify({ prompt: 'legacy', saved_at: Date.now() }));
  assert.equal(takeSong('other').savedPrompt, undefined);
});

test('inline public presets supply the same flag-independent guard as the app', () => {
  for (const file of ['app/template.js', 'presets/[id]/layout.js']) {
    const source = readFileSync(new URL('../app/veyrnox/' + file, import.meta.url), 'utf8');
    assert.match(source, /<HardPaywallGate[^>]*>\s*\{children\}/);
    assert.doesNotMatch(source, /hardPaywallEnabled/);
  }
});
