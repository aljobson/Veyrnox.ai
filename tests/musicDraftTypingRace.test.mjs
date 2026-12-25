import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import {
  mergeMusicStyleDirection, splitMusicStyleDirection, replaceMusicStyleText,
} from '../app/veyrnox/_components/music/musicStyleDirection.js';
import { stripSongLanguageDirective } from '../lib/musicSongLanguages.js';

function load(path, imports = {}) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => imports[id] ?? {}, loaded, loaded.exports);
  return loaded.exports;
}

// A minimal hook runtime: state setters apply at once, effects re-run on dependency change with cleanup.
function hookHarness() {
  let cursor = 0;
  let effects = [];
  const slots = [];
  const changed = (old, deps) => !old || deps.some((value, index) => !Object.is(value, old.deps[index]));
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) {
        const slot = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = next => { slot.value = typeof next === 'function' ? next(slot.value) : next; };
        slots[i] = slot;
      }
      return [slots[i].value, slots[i].set];
    },
    useRef(value) { const i = cursor++; if (!slots[i]) slots[i] = { value: { current: value } }; return slots[i].value; },
    useCallback(value, deps) { const i = cursor++; if (changed(slots[i], deps)) slots[i] = { deps, value }; return slots[i].value; },
    useEffect(effect, deps) {
      const i = cursor++, old = slots[i];
      if (!changed(old, deps)) return;
      old?.cleanup?.();
      const slot = { deps, cleanup: null };
      slots[i] = slot;
      effects.push(() => { slot.cleanup = effect() || null; });
    },
  };
  return { hooks, render(call) { cursor = 0; effects = []; const result = call(); effects.forEach(run => run()); return result; } };
}

async function typingSession(t, { replyToSave }) {
  const timers = new Map();
  let nextTimer = 0;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    setTimeout(fn) { timers.set(++nextTimer, fn); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
  } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete globalThis.window; });

  const server = { draft: { id: 'd1', provider_contract: 'crun-suno-v1', model_id: 'ace-step-1.5', lyrics: '', styles: '', title: '', revision: 1 } };
  const replies = [];
  let saves = 0;
  const gatewayFetch = (path, init) => {
    if (!init) return Promise.resolve({ provider_contract: server.draft.provider_contract, draft: { ...server.draft } });
    const body = JSON.parse(init.body);
    saves += 1;
    return new Promise((resolve, reject) => replies.push(() => replyToSave({ body, server, saves, resolve, reject })));
  };
  const harness = hookHarness();
  const { useMusicCustomDraft } = load('app/veyrnox/_components/music/useMusicCustomDraft.js', {
    react: harness.hooks,
    '../../_lib/gateway': { gatewayFetch },
    '../../../../lib/musicSongLanguages.js': { stripSongLanguageDirective },
  });
  const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
  let custom = harness.render(() => useMusicCustomDraft({ active: true }));
  const rerender = () => { custom = harness.render(() => useMusicCustomDraft({ active: true })); };
  const fireTimers = async () => { const due = [...timers.values()]; timers.clear(); due.forEach(fn => fn()); await settle(); rerender(); };
  const ack = async () => { replies.shift()?.(); await settle(); rerender(); };
  await fireTimers();
  return { get custom() { return custom; }, server, rerender, fireTimers, ack, replies,
    type(field, text) { custom.update(field, custom.draft[field] + text); rerender(); } };
}

const acceptSave = ({ body, server, resolve }) => {
  server.draft = { ...server.draft, lyrics: body.lyrics, styles: body.styles, title: body.title, revision: server.draft.revision + 1 };
  resolve({ draft: { ...server.draft } });
};

test('keystrokes typed while a save is in flight survive its acknowledgement', async t => {
  const s = await typingSession(t, { replyToSave: acceptSave });
  s.type('lyrics', 'And ');
  await s.fireTimers();                 // autosave sends "And "
  s.type('lyrics', 'l');                // typed during the round trip
  await s.ack();                        // "Saved privately · revision 2"
  s.type('lyrics', 'et them');
  assert.equal(s.custom.draft.lyrics, 'And let them');
  await s.fireTimers();
  await s.ack();
  assert.equal(s.server.draft.lyrics, 'And let them');
});

test('a stale-contract reply during typing keeps the text on screen and saves it to the current draft', async t => {
  let stale = true;
  const s = await typingSession(t, { replyToSave: (reply) => {
    if (stale) { stale = false; return reply.reject({ code: 'contract_stale' }); }
    return acceptSave(reply);
  } });
  s.server.draft = { ...s.server.draft, lyrics: 'And ', styles: 'electric ', revision: 4 };
  s.type('lyrics', 'And ');
  s.type('styles', 'electric ');
  await s.fireTimers();                 // save sends "And " / "electric "
  s.type('lyrics', 'l');                // typed while the reply is on its way
  s.type('styles', 'g');
  await s.ack();                        // server: contract_stale -> the hook re-reads the draft
  s.type('lyrics', 'et them');
  s.type('styles', 'uitar');
  assert.equal(s.custom.draft.lyrics, 'And let them');
  assert.equal(s.custom.draft.styles, 'electric guitar');
  assert.equal(s.custom.previousText, null, 'nothing was replaced, so there is nothing to copy back');
  await s.fireTimers();
  await s.ack();
  assert.equal(s.server.draft.lyrics, 'And let them');
  assert.equal(s.server.draft.styles, 'electric guitar');
});

test('a stale reply never pulls another draft\'s text into the editor while typing', async t => {
  let stale = true;
  const s = await typingSession(t, { replyToSave: (reply) => {
    if (stale) {
      stale = false;
      reply.server.draft = { id: 'other', provider_contract: 'crun-suno-v1', model_id: 'ace-step-1.5', lyrics: '', styles: '[Smart direction: Voice: Instrumental]', title: 'Harbour proof', revision: 9 };
      return reply.reject({ code: 'draft_stale' });
    }
    return acceptSave(reply);
  } });
  s.type('lyrics', 'again');
  await s.fireTimers();
  s.type('lyrics', '!');
  await s.ack();
  assert.equal(s.custom.draft.lyrics, 'again!');
  assert.equal(s.custom.draft.title, '');
  assert.equal(s.custom.draft.styles, '');
  assert.equal(s.custom.draft.id, 'other');
  await s.fireTimers();
  await s.ack();
  assert.deepEqual({ lyrics: s.server.draft.lyrics, title: s.server.draft.title, revision: s.server.draft.revision }, { lyrics: 'again!', title: '', revision: 10 });
});

test('a revision conflict merges without dropping text typed during the round trip', async t => {
  let conflict = true;
  const s = await typingSession(t, { replyToSave: (reply) => {
    if (conflict) {
      conflict = false;
      reply.server.draft = { ...reply.server.draft, title: 'Named elsewhere', revision: reply.server.draft.revision + 1 };
      return reply.reject({ code: 'revision_conflict', body: { draft: { ...reply.server.draft } } });
    }
    return acceptSave(reply);
  } });
  s.type('lyrics', '96 ');
  await s.fireTimers();
  s.type('lyrics', 'b');
  await s.ack();
  s.type('lyrics', 'pm');
  assert.equal(s.custom.draft.lyrics, '96 bpm');
  assert.equal(s.custom.draft.title, 'Named elsewhere');
});

test('a revision conflict unpacks server-appended song language suffix from server.styles', async t => {
  let conflict = true;
  const s = await typingSession(t, { replyToSave: (reply) => {
    if (conflict) {
      conflict = false;
      reply.server.draft = {
        ...reply.server.draft,
        styles: 'warm indie folk\n[Song language: Spanish vocals]',
        title: 'From another tab',
        revision: reply.server.draft.revision + 1,
      };
      return reply.reject({ code: 'revision_conflict', body: { draft: { ...reply.server.draft } } });
    }
    return acceptSave(reply);
  } });
  s.type('lyrics', 'Under the stars');
  await s.fireTimers();
  await s.ack();
  assert.equal(s.custom.conflict, null);
  assert.equal(s.custom.draft.styles, 'warm indie folk');
  assert.equal(s.custom.draft.song_language, 'es');
  assert.equal(s.custom.draft.lyrics, 'Under the stars');
  assert.equal(s.custom.draft.title, 'From another tab');
});

test('Automatic mode preserves user-written style text like "Soft jazz, English vocals" on save and conflict', async t => {
  let conflict = true;
  const s = await typingSession(t, { replyToSave: (reply) => {
    if (conflict) {
      conflict = false;
      reply.server.draft = {
        ...reply.server.draft,
        styles: 'Soft jazz, English vocals',
        title: 'From another tab',
        revision: reply.server.draft.revision + 1,
      };
      return reply.reject({ code: 'revision_conflict', body: { draft: { ...reply.server.draft } } });
    }
    return acceptSave(reply);
  } });
  s.type('lyrics', 'Midnight saxophone');
  await s.fireTimers();
  await s.ack();
  assert.equal(s.custom.conflict, null);
  assert.equal(s.custom.draft.styles, 'Soft jazz, English vocals');
  assert.equal(s.custom.draft.song_language, 'auto');
});

test('Smart direction is split out of the editable style text and kept when the text is edited', () => {
  const saved = 'Warm piano, 84 bpm\n[Smart direction: Voice: Instrumental; Mood: Calm]';
  assert.deepEqual(splitMusicStyleDirection(saved), {
    text: 'Warm piano, 84 bpm',
    direction: { voice: 'Instrumental', genre: '', mood: 'Calm', tempo: '', structure: '' },
  });
  assert.deepEqual(splitMusicStyleDirection('[Smart direction: Voice: Instrumental]'), {
    text: '', direction: { voice: 'Instrumental', genre: '', mood: '', tempo: '', structure: '' },
  });
  assert.equal(splitMusicStyleDirection('Plain style').text, 'Plain style');
  assert.equal(replaceMusicStyleText(saved, 'Warm piano, 90 bpm', 500), 'Warm piano, 90 bpm\n[Smart direction: Voice: Instrumental; Mood: Calm]');
  assert.equal(replaceMusicStyleText('', 'Dream pop', 500), 'Dream pop');
  // Text the user types is trimmed to the room the direction leaves, never the direction itself.
  const tight = replaceMusicStyleText('[Smart direction: Mood: Calm]', 'x'.repeat(40), 40);
  assert.equal(Array.from(tight).length <= 40, true);
  assert.match(tight, /\[Smart direction: Mood: Calm\]$/);
  assert.equal(mergeMusicStyleDirection('Pop', { voice: '', genre: '', mood: '', tempo: '', structure: '' }), 'Pop');
});

test('another page may take over only when the lyrics are saved', async t => {
  let refuse = true;
  const s = await typingSession(t, { replyToSave: reply => refuse ? reply.reject({ code: 'network_error' }) : acceptSave(reply) });
  assert.equal(await s.custom.readyToLeave(), true, 'nothing typed');
  s.type('lyrics', 'And let them');
  await s.fireTimers(); await s.ack();
  assert.equal(s.custom.dirty, false, 'a failed save is not dirty, and not saved');
  const failed = s.custom.readyToLeave(); await s.ack();
  assert.equal(await failed, false);
  refuse = false;
  const saved = s.custom.readyToLeave(); await s.ack();
  assert.equal(await saved, true);
  assert.equal(s.server.draft.lyrics, 'And let them');
});

test('a save that is still going is waited for, and later words are saved on top of it', async t => {
  const s = await typingSession(t, { replyToSave: acceptSave });
  s.type('lyrics', 'And ');
  await s.fireTimers();                 // autosave sends "And "
  const same = s.custom.readyToLeave(); await s.ack();
  assert.equal(await same, true);
  assert.equal(s.replies.length, 0, 'the same words are not sent twice');
  s.type('lyrics', 'let ');
  await s.fireTimers();
  s.type('lyrics', 'them');
  const later = s.custom.readyToLeave(); await s.ack(); await s.ack();
  assert.equal(await later, true);
  assert.equal(s.server.draft.lyrics, 'And let them');
});

test('an open choice between two versions holds the page', async t => {
  const s = await typingSession(t, { replyToSave: ({ server, reject }) => {
    server.draft = { ...server.draft, lyrics: 'Other tab', revision: server.draft.revision + 1 };
    reject({ code: 'revision_conflict', body: { draft: { ...server.draft } } });
  } });
  s.type('lyrics', 'This tab');
  await s.fireTimers(); await s.ack();
  assert.ok(s.custom.conflict);
  assert.equal(await s.custom.readyToLeave(), false);
});
