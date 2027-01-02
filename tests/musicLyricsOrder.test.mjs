import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from './helpers/musicSongWindow.mjs';

const MUSIC = 'app/veyrnox/_components/music';
const MODEL = { id: 'ace-step-1.5', provider_contract: 'crun-suno-v1', generation_modes: ['simple', 'custom'], available: true, controls: { suno_model: ['v6'] } };
const ENTITLEMENTS = { available: true, models: [MODEL] };

/** The server prices the draft it holds, whatever the page shows. */
function songServer() {
  const server = {
    draft: { id: 'd1', provider_contract: MODEL.provider_contract, model_id: MODEL.id, lyrics: '', styles: '', title: '', revision: 1 },
    failSaves: 0,
    failLoads: false,
    priced: [],
    async fetch(_path, init) {
      if (!init && server.failLoads) throw Object.assign(new Error('network'), { code: 'network_error' });
      if (!init) return { provider_contract: MODEL.provider_contract, draft: { ...server.draft } };
      if (server.failSaves > 0) { server.failSaves -= 1; throw Object.assign(new Error('network'), { code: 'network_error' }); }
      const { lyrics, styles, title } = JSON.parse(init.body);
      server.draft = { ...server.draft, lyrics, styles, title, revision: server.draft.revision + 1 };
      return { draft: { ...server.draft } };
    },
    async price(request) { server.priced.push({ words: server.draft.lyrics, current: request.draft_revision === server.draft.revision }); return null; },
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
      return () => { chat = useChatMusicGeneration({ active: true, prompt: '' }); return null; };
    }, null, {}, { gatewayFetch: server.fetch, outside: {
      [`${MUSIC}/useMusicServerState`]: { useMusicServerState: () => ({ entitlements: ENTITLEMENTS, quote: null, busy: '', generations: [], clearQuote() {}, quoteRevisionNow: () => 1, reviewQuote: server.price, reload() {} }) },
    } });
    chat.setCustom(true);
    chat.updateControl('rightsConfirmed', true);
    await view.settle();
    await view.tick();
    return { view, write: (field, text) => chat.updateDraft(field, text), create: async () => { await chat.action(); await view.settle(); }, says: () => chat.error };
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
