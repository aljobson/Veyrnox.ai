import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from './helpers/musicSongWindow.mjs';

const MUSIC = 'app/veyrnox/_components/music';
const MODEL = { id: 'ace-step-1.5', provider_contract: 'crun-suno-v1', generation_modes: ['simple', 'custom'], available: true, controls: { suno_model: ['v6'] } };
const ENTITLEMENTS = { available: true, balance: 100, concurrency_limit: 4, models: [MODEL] };
const refusal = (code, body) => Object.assign(new Error(code), { code, status: 409, body });

/** The server prices and sells the draft it holds, whatever the page shows. */
function songServer() {
  const server = {
    draft: { id: 'd1', provider_contract: MODEL.provider_contract, model_id: MODEL.id, lyrics: '', styles: '', title: '', revision: 1 },
    failSaves: 0,
    failLoads: false,
    newTerms: false,
    priced: [],
    sold: [],
    async fetch(path, init) {
      if (path === '/music/entitlements') return ENTITLEMENTS;
      if (path === '/music/generation-quotes') return server.price(JSON.parse(init.body));
      if (path === '/music/generations') {
        server.sold.push(server.priced.at(-1).words);
        return { generation_id: 'g1', state: 'debited', balance_after: 90, candidates: [{ ordinal: 1, label: 'A', job_id: 'j1', state: 'queued' }, { ordinal: 2, label: 'B', job_id: 'j2', state: 'queued' }] };
      }
      if (!init && server.failLoads) throw Object.assign(new Error('network'), { code: 'network_error' });
      if (!init) return { provider_contract: MODEL.provider_contract, draft: { ...server.draft } };
      if (server.failSaves > 0) { server.failSaves -= 1; throw Object.assign(new Error('network'), { code: 'network_error' }); }
      const { revision, lyrics, styles, title } = JSON.parse(init.body);
      if (revision !== server.draft.revision) throw refusal('revision_conflict', { draft: { ...server.draft } });
      server.draft = { ...server.draft, lyrics, styles, title, revision: server.draft.revision + 1 };
      return { draft: { ...server.draft } };
    },
    async price(request) {
      if (server.newTerms) { server.newTerms = false; throw refusal('contract_stale'); }
      server.priced.push({ words: server.draft.lyrics, current: request.draft_revision === server.draft.revision });
      return { quote_id: `q${server.priced.length}`, total_credits: 10, balance: 100, affordable: true, provider_contract: MODEL.provider_contract, model_id: MODEL.id };
    },
    saveInAnotherTab(lyrics) { server.draft = { ...server.draft, lyrics, revision: server.draft.revision + 1 }; },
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
        return SunoCustomDraftFields({ custom, entitlements: ENTITLEMENTS, busy: '', clearQuote() {}, quoteRevisionNow: () => 1, reviewQuote: server.price, hasSharedSlot: true });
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
  async 'the chat page'(t, server) {
    let chat;
    const view = await mount(t, (load) => {
      const { useChatMusicGeneration } = load('app/veyrnox/_components/chat/useChatMusicGeneration.js');
      const { MediaComposer } = load('app/veyrnox/_components/chat/MediaComposer.js');
      return () => {
        chat = useChatMusicGeneration({ active: true, prompt: '' });
        return chat.suno ? MediaComposer({ kind: 'audio', media: chat, prompt: '' }) : null;
      };
    }, null, {}, { gatewayFetch: server.fetch, outside: {
      'app/veyrnox/_components/chat/usePromptTextarea': { usePromptTextarea: nothing },
      'app/veyrnox/_components/PromptTools': { DictateButton: nothing },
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
      await new Promise((resolve) => setTimeout(resolve, 5)); // a price for changed terms is asked for one timer later
      await view.settle();
    };
    return { view, write: (field, text) => chat.updateDraft(field, text), create, says: () => chat.error };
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
    assert.deepEqual(server.priced, [{ words: 'NEW WORDS', current: true }]);
    assert.equal(page.says(), '');
  });

  test(`${place}: while the words still cannot be saved, Create prices nothing and the page says why`, async (t) => {
    const { server, page } = await oldWordsSavedThenNewOnesNot(t, 2);
    assert.deepEqual(server.priced, []);
    assert.match(page.says(), /Your text remains on this page/);
  });
}

test('the chat page: a draft that cannot be loaded, which has a message of its own, is not reported twice', async (t) => {
  const server = songServer();
  server.failLoads = true;
  const page = await PLACES['the chat page'](t, server);
  assert.equal(page.says(), '');
});

/** Chat, with words that were saved here and then changed in another tab. */
async function chatWithOtherWordsSavedElsewhere(t) {
  const server = songServer();
  const page = await PLACES['the chat page'](t, server);
  page.write('styles', 'warm soul');
  page.write('lyrics', 'WORDS TYPED HERE');
  await page.view.settle();
  await page.view.tick();
  server.saveInAnotherTab('WORDS FROM THE OTHER TAB');
  return { server, page };
}

for (const [choice, bought] of [['Keep my version', 'WORDS TYPED HERE, THEN CHANGED'], ['Use server version', 'WORDS FROM THE OTHER TAB']]) {
  test(`the chat page: when both tabs changed the words, it says so and "${choice}" buys that version`, async (t) => {
    const { server, page } = await chatWithOtherWordsSavedElsewhere(t);
    page.write('lyrics', 'WORDS TYPED HERE, THEN CHANGED');
    await page.view.settle();
    await page.view.tick();
    assert.match(page.view.text(), /A newer draft exists/);
    assert.equal(page.view.canPress('Review price'), false);

    await page.view.press(choice);
    await page.create();
    await page.create();
    assert.deepEqual(server.sold, [bought]);
  });
}

test('the chat page: putting your own words back takes off the price of the words they replace', async (t) => {
  const { server, page } = await chatWithOtherWordsSavedElsewhere(t);
  server.newTerms = true;
  await page.create();
  assert.deepEqual(server.priced.map(({ words }) => words), ['WORDS FROM THE OTHER TAB']);

  await page.view.press('Copy previous text into this draft');
  assert.equal(page.view.canPress(/^Send/), false);
  await page.create();
  await page.create();
  assert.deepEqual(server.sold, ['WORDS TYPED HERE']);
});
