import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from './helpers/musicSongWindow.mjs';

const MUSIC = 'app/veyrnox/_components/music';
const MODEL = { id: 'ace-step-1.5', provider_contract: 'crun-suno-v1', generation_modes: ['simple', 'custom'], available: true, controls: { suno_model: ['v6'] }, counters: { prompt: { max: 500 } } };
const ENTITLEMENTS = { available: true, balance: 100, concurrency_limit: 4, models: [MODEL] };
const refusal = (code, body) => Object.assign(new Error(code), { code, status: 409, body });
const offline = () => Object.assign(new Error('network'), { code: 'network_error' });
const lyrics = (songs) => songs.map((song) => song.lyrics);

function songServer() {
  const accepted = new Set();
  const server = {
    draft: { id: 'd1', provider_contract: MODEL.provider_contract, model_id: MODEL.id, lyrics: '', styles: '', title: '', revision: 1 },
    failSaves: 0,
    failLoads: false,
    loading: null,
    newTerms: false,
    nextOrder: null,
    priced: [],
    sold: [],
    async fetch(path, init) {
      if (path === '/music/entitlements') return ENTITLEMENTS;
      if (path === '/music/generation-quotes') return server.price(JSON.parse(init.body));
      if (path === '/music/generations') {
        const step = server.nextOrder;
        server.nextOrder = null;
        const order = () => server.sell(JSON.parse(init.body));
        return step ? step(order) : order();
      }
      if (!init) await server.loading;
      if (!init && server.failLoads) throw offline();
      if (!init) return { provider_contract: MODEL.provider_contract, draft: { ...server.draft } };
      if (server.failSaves > 0) { server.failSaves -= 1; throw offline(); }
      const { provider_contract: terms, revision, lyrics, styles, title } = JSON.parse(init.body);
      if (terms !== MODEL.provider_contract) throw refusal('contract_stale');
      if (revision !== server.draft.revision) throw refusal('revision_conflict', { draft: { ...server.draft } });
      server.draft = { ...server.draft, lyrics, styles, title, revision: server.draft.revision + 1 };
      return { draft: { ...server.draft } };
    },
    async price({ mode, prompt, draft_revision: revision }) {
      if (server.newTerms) { server.newTerms = false; throw refusal('contract_stale'); }
      if (mode === 'custom' && revision !== server.draft.revision) throw refusal('revision_conflict');
      server.priced.push(mode === 'custom' ? server.draft : { prompt });
      return { quote_id: server.priced.length, total_credits: 10, balance: 100, affordable: true, provider_contract: MODEL.provider_contract, model_id: MODEL.id };
    },
    sell({ quote_id: quote, idempotency_key: key }) {
      if (!accepted.has(key)) server.sold.push(server.priced[quote - 1]);
      accepted.add(key);
      return { generation_id: 'g1', state: 'debited', balance_after: 90, candidates: [{ ordinal: 1, label: 'A', job_id: 'j1', state: 'queued' }, { ordinal: 2, label: 'B', job_id: 'j2', state: 'queued' }] };
    },
    saveInAnotherTab(change) { server.draft = { ...server.draft, ...change, revision: server.draft.revision + 1 }; },
  };
  return server;
}

const nothing = () => null;
const PLACES = {
  async 'the Lyrics form'(t, server) {
    let custom;
    const view = await mount(t, (load) => {
      const { useMusicCustomDraft } = load(`${MUSIC}/useMusicCustomDraft.js`);
      const { SunoCustomDraftFields } = load(`${MUSIC}/SunoCustomDraftFields.jsx`);
      return () => {
        custom = useMusicCustomDraft({ active: true });
        return SunoCustomDraftFields({ custom, entitlements: ENTITLEMENTS, busy: '', clearQuote() {}, quoteRevisionNow: () => 1, reviewQuote: (request) => server.price(request).catch(nothing), hasSharedSlot: true });
      };
    }, null, {}, { gatewayFetch: server.fetch, outside: {
      [`${MUSIC}/MusicCreateAction`]: { MusicCreateAction: ({ review }) => ({ type: 'button', props: { children: 'Create', onClick: review } }) },
      [`${MUSIC}/MusicAdvancedDirectionFields`]: { MusicAdvancedDirectionFields: nothing, canMergeMusicStyleDirection: () => true, mergeMusicStyleDirection: (styles) => styles },
      [`${MUSIC}/MusicCreateSession`]: { useMusicCreateSession: () => ({}) },
      [`${MUSIC}/useMusicLyricsAssistant`]: { useMusicLyricsAssistant: () => ({}) },
      [`${MUSIC}/MusicCreateControlsRow`]: { MusicCreateControlsRow: nothing },
      [`${MUSIC}/MusicSongLanguageField`]: { MusicSongLanguageField: nothing },
      [`${MUSIC}/MusicLyricsToolbar`]: { MusicLyricsToolbar: nothing },
      'app/veyrnox/_components/LiveSlider': { LiveSlider: nothing },
    } });
    await view.tick();
    await view.change(view.fields().find(({ node }) => node.props.type === 'checkbox'));
    return { view, write: (field, text) => custom.update(field, text), create: () => view.press('Create'), says: () => custom.error };
  },
  async 'the chat page'(t, server, { brief = '' } = {}) {
    let chat; let microphone;
    const view = await mount(t, (load) => {
      const { useChatMusicGeneration } = load('app/veyrnox/_components/chat/useChatMusicGeneration.js');
      const { MediaComposer } = load('app/veyrnox/_components/chat/MediaComposer.js');
      return () => {
        chat = useChatMusicGeneration({ active: true, prompt: brief });
        return chat.suno ? MediaComposer({ kind: 'audio', media: chat, prompt: brief }) : null;
      };
    }, null, {}, { gatewayFetch: server.fetch, outside: {
      'app/veyrnox/_components/chat/usePromptTextarea': { usePromptTextarea: nothing },
      'app/veyrnox/_components/PromptTools': { appendSpoken: (words, spoken) => `${words} ${spoken}`, DictateButton: ({ disabled, onText }) => { microphone = onText; return { type: 'button', props: { children: 'Dictate', disabled } }; } },
      'app/veyrnox/_components/SourcePickers': {},
      'app/veyrnox/_components/LibraryPicker': {},
      'app/veyrnox/_components/AddFilesDialog': {},
      'app/veyrnox/_components/SpeechSongNudge': {},
      'app/veyrnox/_components/PromptCount': {},
      'app/veyrnox/_components/Icon': {},
      'components/BindingText': {},
      [`${MUSIC}/MusicSunoControls`]: {},
    } });
    await view.tick();
    chat.setCustom(true);
    chat.updateControl('rightsConfirmed', true);
    await view.settle();
    await view.tick();
    const create = async () => {
      await view.press(view.canPress('Review price') ? 'Review price' : /^Send/);
      await new Promise((resolve) => setTimeout(resolve, 5)); // a price for changed terms is asked one timer later
      await view.settle();
    };
    return { view, write: (field, text) => chat.updateDraft(field, text), speak: (words) => microphone(words), create, says: () => chat.error, async useBrief() { chat.setCustom(false); await view.settle(); } };
  },
};

for (const [place, openPage] of Object.entries(PLACES)) {
  const oldWordsSavedThenNewOnesNot = async (t, failures) => {
    const server = songServer();
    const page = await openPage(t, server);
    page.write('styles', 'warm soul');
    page.write('lyrics', 'OLD WORDS');
    await page.view.settle();
    await page.view.tick();
    assert.equal(server.draft.lyrics, 'OLD WORDS');
    server.failSaves = failures;
    page.write('lyrics', 'NEW WORDS');
    await page.view.settle();
    await page.view.tick();
    await page.create();
    return { server, page };
  };

  test(`${place}: after a failed save, Create prices the words on screen`, async (t) => {
    const { server, page } = await oldWordsSavedThenNewOnesNot(t, 1);
    assert.deepEqual(lyrics(server.priced), ['NEW WORDS']);
    assert.equal(page.says(), '');
  });

  test(`${place}: while the words still cannot be saved, Create prices nothing and the page says why`, async (t) => {
    const { server, page } = await oldWordsSavedThenNewOnesNot(t, 2);
    assert.deepEqual(server.priced, []);
    assert.match(page.says(), /Your text remains on this page/);
  });
}

/** A page whose saved words were then changed in another tab. */
async function wordsChangedElsewhere(t, openPage, change = { lyrics: 'WORDS FROM THE OTHER TAB' }) {
  const server = songServer();
  const page = await openPage(t, server);
  page.write('styles', 'warm soul');
  page.write('title', 'TITLE TYPED HERE');
  page.write('lyrics', 'WORDS TYPED HERE');
  await page.view.settle();
  await page.view.tick();
  server.saveInAnotherTab(change);
  return { server, page };
}

/** The same, and then changed here too. */
async function wordsChangedInBoth(t, openPage) {
  const { server, page } = await wordsChangedElsewhere(t, openPage);
  page.write('lyrics', 'WORDS CHANGED HERE TOO');
  await page.view.settle();
  await page.view.tick();
  return { server, page };
}

for (const [place, openPage] of Object.entries(PLACES)) {
  for (const [choice, words] of [['Keep my version', 'WORDS CHANGED HERE TOO'], ['Use server version', 'WORDS FROM THE OTHER TAB']]) {
    test(`${place}: when both tabs changed the words, "${choice}" prices that version`, async (t) => {
      const { server, page } = await wordsChangedInBoth(t, openPage);
      await page.view.press(choice);
      await page.create();
      assert.deepEqual(lyrics(server.priced), [words]);
    });
  }
}

test('the chat page: while the two versions wait for a choice, it says so and nothing can be priced', async (t) => {
  const { page } = await wordsChangedInBoth(t, PLACES['the chat page']);
  assert.match(page.view.text(), /A newer draft exists/);
  assert.equal(page.view.canPress('Review price'), false);
});

test('the chat page: a saved song that cannot be loaded says so once, takes no words, and comes back with Retry', async (t) => {
  const server = songServer();
  server.draft = { ...server.draft, lyrics: 'SAVED WORDS', styles: 'warm soul' };
  server.failLoads = true;
  const page = await PLACES['the chat page'](t, server);
  const usable = () => page.view.fields().filter(({ off }) => !off).map(({ node }) => node.props.value);
  assert.equal(page.view.text().split('The private draft could not be loaded').length - 1, 1);
  assert.deepEqual(usable(), []);
  assert.equal(page.view.canPress('Dictate'), false);

  server.failLoads = false;
  page.speak('SPOKEN WORDS');
  for (let n = 0; n < 4; n += 1) { await page.view.settle(); await page.view.tick(); }
  assert.equal(server.draft.lyrics, 'SAVED WORDS', 'speech that began before the song closed is not saved over it');

  let arrive;
  server.loading = new Promise((resolve) => { arrive = resolve; });
  await page.view.press('Retry');
  assert.deepEqual(usable(), [], 'a blank form typed in now would be saved over the song');
  arrive();
  await page.view.settle();
  assert.ok(usable().includes('SAVED WORDS'));
  assert.equal(page.view.canPress('Dictate'), true);
});

for (const [field, mine] of [['title', 'TITLE TYPED HERE'], ['lyrics', 'WORDS TYPED HERE'], ['styles', 'warm soul']]) {
  test(`the chat page: putting your own ${field} back takes off the price of the one it replaces`, async (t) => {
    const { server, page } = await wordsChangedElsewhere(t, PLACES['the chat page'], { [field]: 'FROM THE OTHER TAB' });
    server.newTerms = true;
    await page.create();
    assert.deepEqual(server.priced.map((song) => song[field]), ['FROM THE OTHER TAB']);

    await page.view.press('Copy previous text into this draft');
    assert.equal(page.view.canPress(/^Send/), false);
    await page.create();
    await page.create();
    assert.deepEqual(server.sold.map((song) => song[field]), [mine]);
  });
}

test('the chat page: a brief whose answer was lost is charged once, also when the Custom draft arrives in between', async (t) => {
  const server = songServer();
  let arrive;
  server.loading = new Promise((resolve) => { arrive = resolve; });
  const page = await PLACES['the chat page'](t, server, { brief: 'a slow song about rain' });
  await page.useBrief();
  await page.create();
  server.nextOrder = (order) => { order(); throw offline(); };
  await page.create();
  assert.equal(server.sold.length, 1);

  server.draft = { ...server.draft, lyrics: 'SAVED WORDS' };
  arrive();
  await page.view.settle();
  await page.create();
  await page.create();
  assert.deepEqual(server.sold, [{ prompt: 'a slow song about rain' }]);
});

test('the chat page: a save that fails is not hidden behind an older refusal', async (t) => {
  const { server, page } = await wordsChangedElsewhere(t, PLACES['the chat page'], {});
  server.draft = { ...server.draft, revision: server.draft.revision - 1 };
  await page.create();
  server.nextOrder = () => { throw refusal('quote_expired'); };
  await page.create();
  assert.match(page.view.text(), /That quote expired/);

  server.failSaves = 2;
  page.write('lyrics', 'NEW WORDS');
  await page.view.settle();
  await page.view.tick();
  await page.create();
  assert.match(page.view.text(), /Your text remains on this page/);
  assert.doesNotMatch(page.view.text(), /That quote expired/);
});
