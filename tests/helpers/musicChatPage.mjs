// Chat's song box under the place where its songs appear, put together as ChatWorkspace does, and a pretend server for it.
import { shop } from './musicSongShop.mjs';
import { mount } from './musicSongWindow.mjs';

const CHAT = 'app/veyrnox/_components/chat';
const MUSIC = 'app/veyrnox/_components/music';
const CONTRACT = 'crun-suno-v1';
const MODEL = { id: 'ace-step-1.5', name: 'Music Pro', provider_contract: CONTRACT, generation_modes: ['simple', 'custom'], available: true, controls: { suno_model: ['v6'] }, counters: { prompt: { max: 500 } } };
export const SAVED = { title: 'Night Train', lyrics: 'All aboard tonight', styles: 'Warm soul' };
const nothing = () => null;

export async function openChat(t, server, { brief = '', ...place } = {}) {
  let chat; let microphone;
  const view = await mount(t, (load, { useState }) => {
    const { useChatMusicGeneration } = load(`${CHAT}/useChatMusicGeneration.js`);
    const { MediaComposer } = load(`${CHAT}/MediaComposer.js`);
    const { MediaCanvas } = load(`${CHAT}/MediaCanvas.js`);
    return () => {
      const [prompt, setPrompt] = useState(brief);
      chat = useChatMusicGeneration({ active: true, prompt });
      if (chat.resolved && !chat.suno) return 'The box for other audio';
      const media = { ...chat, suno: true };
      return [MediaCanvas({ kind: 'audio', media }), MediaComposer({ kind: 'audio', media, prompt, onPrompt: setPrompt })];
    };
  }, null, {}, { gatewayFetch: server.fetch, ...place, outside: {
    'app/veyrnox/_components/PromptTools': { appendSpoken: (words, spoken) => `${words} ${spoken}`, DictateButton: ({ disabled, onText }) => { microphone = onText; return { type: 'button', props: { children: 'Dictate', disabled } }; } },
    [`${CHAT}/usePromptTextarea`]: { usePromptTextarea: nothing },
    [`${MUSIC}/MusicCandidateProgress`]: { MusicCandidateProgress: nothing },
    [`${MUSIC}/MusicCandidateCancel`]: { MusicCandidateCancel: nothing },
    [`${MUSIC}/MusicSunoControls`]: {},
    ...Object.fromEntries(['SourcePickers', 'LibraryPicker', 'AddFilesDialog', 'SpeechSongNudge', 'PromptCount', 'JobAssetPreview', 'StudioJobGrid', 'Icon'].map((name) => [`app/veyrnox/_components/${name}`, { Icon: nothing }])),
    'components/BindingText': {},
  } });
  await view.tick();
  return { view, get chat() { return chat; }, speak: (words) => microphone(words) };
}

/** The song shop, with what Chat reads besides: the model it may sell and the saved Custom song. */
export function chatShop() {
  const server = shop();
  const order = server.fetch;
  let draft = { id: 'd1', provider_contract: CONTRACT, model_id: MODEL.id, ...SAVED, revision: 1 };
  return Object.assign(server, {
    readDraft() {},
    models: () => ({ available: true, balance: 100, concurrency_limit: 4, models: [MODEL] }),
    async fetch(path, init) {
      if (path === '/music/entitlements') return server.models();
      if (path !== '/music/drafts/custom') return order(path, init);
      if (init?.body) draft = { ...draft, ...JSON.parse(init.body), revision: draft.revision + 1 };
      else await server.readDraft();
      return { provider_contract: CONTRACT, draft };
    },
  });
}
