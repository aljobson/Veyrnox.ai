import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as model from '../app/veyrnox/_lib/music/video/model.mjs';
import { composeShot, videoRequest } from '../app/veyrnox/_lib/music/video/promptRules.mjs';
import { plainPrompt } from '../app/veyrnox/_lib/plainPrompt.mjs';
import { parseMusicVideoQuote } from '../lib/musicVideoInput.js';
import { postMusicVideoQuote } from '../lib/musicVideoApi.js';
import { runMusicVideoDispatch } from '../lib/musicVideoDispatch.js';
import { readCreateSource } from './helpers/createSource.mjs';

const require = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ID = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const LITE = 'veo-3.1-lite-kie', FAST = 'veo-3.1-fast-kie';
const base = { version_id: ID(1), start_ms: 0, length_seconds: 8, aspect: '9:16', look: 'Neon', shots: ['A street'] };
const INVALID = { ok: false, error: 'invalid_request' };

// The prompt is Create a Video's prompt.
test('a music video shot ends with exactly the text Create a Video sends for the same prompt', () => {
  const body = readCreateSource().match(/function finalPrompt\(\) \{([\s\S]*?)\n  \}/)[1];
  const create = new Function('prompt', 'templateData', 'model', 'characterOn', 'takesCamera', 'cinemaOn', 'recoveredPrompt', 'plainPrompt', body);
  for (const typed of ['  Rain on the bridge \n', 'Two\nlines', '雨の橋']) {
    const sent = create(typed, null, { kind: 'video' }, false, false, false, null, plainPrompt);
    assert.equal(composeShot('Wide view.', { prompt: typed }), `Wide view. ${sent}`);
  }
});

test('the prompt box is the one Create a Video uses, with the song inside it and the limit of the chosen model', () => {
  const page = read('app/veyrnox/_components/music/video/VideoNew.jsx'), create = read('app/veyrnox/app/create/CreateForm.js');
  for (const source of [page, create]) { assert.match(source, /create\/PromptBox'/); assert.match(source, /PromptCount'/); }
  const box = page.slice(page.indexOf('<PromptBox '), page.indexOf('</PromptBox>'));
  assert.match(box, /app\.music\.video\.song\.reference'/);
  assert.match(box, /<VideoSongStep /);
  assert.match(box, /<VideoSongReference /);
  assert.match(box, /max=\{promptMax\}/);
  assert.match(page, /const promptMax = promptMaxOf\(model, catalog\)/);
  assert.doesNotMatch(page, /\bPROMPT_MAX\b/);
  assert.doesNotMatch(page, /\b(240|280)\b/);
});

// The request.
const part = { startMs: 0, lengthSeconds: 8, aspect: '9:16', resolution: '720p' };
test('the request names a model only when it is not the default', () => {
  const ask = (id) => videoRequest({ versionId: ID(1), part, mvMode: 'story', style: 'Neon', shots: ['A'], model: id });
  for (const id of [undefined, null, LITE, 'kling-2.6']) assert.equal('model' in ask(id), false, String(id));
  assert.equal(ask(FAST).model, FAST);
  assert.equal(parseMusicVideoQuote(ask(FAST)).modelId, FAST);
});

test('the server reads only listed models, by either of their ids', () => {
  assert.equal(parseMusicVideoQuote({ ...base, model: FAST }).modelId, FAST);
  assert.equal(parseMusicVideoQuote({ ...base, model: 'veo-3.1-fast-a1' }).modelId, FAST);
  assert.deepEqual(parseMusicVideoQuote({ ...base, model: LITE }), parseMusicVideoQuote(base));
  assert.equal(parseMusicVideoQuote({ ...base, model: 'veo-3.1-kie' }).modelId, 'veo-3.1-kie');
  for (const bad of ['google/veo3-1-fast-t2v', '', null, 1, ['x'], {}]) {
    assert.deepEqual(parseMusicVideoQuote({ ...base, model: bad }), INVALID, JSON.stringify(bad));
  }
});

async function quote(body, flags) {
  const steps = [];
  const response = await postMusicVideoQuote(new Request('https://veyrnox.test/api/v1/music/videos/quote', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': ID(2) }, body: JSON.stringify(body),
  }), {
    env: { APP_RUNTIME_FLAGS: JSON.stringify({ musicVideo: true, ...flags }), OPENAI_API_KEY: 'k' },
    dbcfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' },
    r2cfg: { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' },
    call: async (rpc, args) => {
      steps.push([rpc, args]);
      return { consume_upload_request: { ok: true }, music_video_song_source: { ok: true, r2_key: 'k', lyrics: null },
        music_video_quote: { ok: true, quote_id: ID(3), shots: 1, shot_credits: 45, join_credits: 10, total_credits: 55, lines: [], balance: 500, affordable: true, expires_at: 'x' } }[rpc];
    },
    measure: async () => ({ ok: true, durationMs: 60000 }),
    screen: async () => ({ ok: true }),
  });
  return { status: response.status, body: await response.json(), args: steps.find(([name]) => name === 'music_video_quote')?.[1], steps };
}

test('with musicVideoModels off another model is refused before any call; the default is quoted as before', async () => {
  for (const flags of [{}, { musicVideoModels: false }, { musicVideoModels: 'yes' }]) {
    const refused = await quote({ ...base, model: FAST }, flags);
    assert.deepEqual([refused.status, refused.body, refused.steps], [400, { error: 'feature_unavailable' }, []]);
    const plain = await quote({ ...base, model: LITE }, flags);
    assert.equal(plain.status, 200);
    assert.equal('p_shot_model_id' in plain.args, false);
  }
});

test('with the switch on only the model id reaches the quote: no price, endpoint or limit from the client', async () => {
  const chosen = await quote({ ...base, model: 'veo-3.1-fast-a1' }, { musicVideoModels: true });
  assert.equal(chosen.status, 200);
  assert.equal(chosen.args.p_shot_model_id, FAST);
  assert.equal('p_shot_model_id' in (await quote(base, { musicVideoModels: true })).args, false);
  for (const extra of [{ price: 1 }, { endpoint: 'crun:x' }]) assert.equal((await quote({ ...base, model: FAST, ...extra }, { musicVideoModels: true })).status, 400);
});

// The dispatch.
const PROMPT = { prompt: 'a moonlit ocean', aspect_ratio: '9:16' };
const VEO = { ...PROMPT, duration: 8, resolution: '720p' };
// The admitted payload of each model, written out: the migration must freeze exactly these.
const PAYLOADS = {
  'google/veo3-1-lite-t2v': VEO, 'google/veo3-1-fast-t2v': VEO, 'google/veo3-1-t2v': VEO,
  'kling/v2-6': { ...PROMPT, mode: 'pro', duration: 5, audio: false },
  'bytedance/seedance2-0-fast-t2v': { ...PROMPT, duration: 5, resolution: '720p', audio: true },
  'sandai/magi-2-t2v': { ...PROMPT, duration: 5, resolution: '1080p', generate_audio: true },
};
// Kie models go through their own claim: tests/musicVideoKie.test.mjs.
const CRUN_MODELS = model.MUSIC_VIDEO_MODELS.filter(({ endpoint }) => endpoint.startsWith('crun:'));
async function dispatch(endpoint, payloadModel, input) {
  let claimed = false; const sent = [], recorded = [];
  await runMusicVideoDispatch({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', CRUN_ENABLED: 'true', CRUN_API_KEY: 'test' }, {
    now: () => 0,
    rpc: async (name, args) => {
      if (name === 'record_music_video_dispatch') recorded.push(args.p_outcome);
      if (name !== 'claim_music_video_dispatch') return { ok: true };
      if (claimed) return null;
      claimed = true;
      return { job_id: ID(1), attempt_token: '22222222-2222-4222-8222-222222222222', endpoint, attempt_count: 0,
        payload: { model: payloadModel, input: input ?? PAYLOADS[payloadModel] } };
    },
    submit: async () => assert.fail('supplier calls are forbidden'),
    boundary: async (job) => { sent.push(job.provider_endpoint); return { ok: true, providerJobId: 'task' }; },
  });
  return { sent, recorded };
}
test('each listed model is dispatched to its own endpoint; a mismatch or an unlisted one is never sent', async () => {
  for (const { endpoint } of CRUN_MODELS) assert.deepEqual(await dispatch(endpoint, endpoint.slice(5)), { sent: [endpoint], recorded: ['ACCEPTED'] });
  assert.ok(CRUN_MODELS.some(({ endpoint }) => endpoint === 'crun:google/veo3-1-t2v'), 'Veo 3.1 is listed and dispatched');
  for (const [endpoint, name] of [['crun:google/veo3-1-fast-t2v', 'google/veo3-1-lite-t2v'], ['crun:google/veo3-1-lite-t2v', 'google/veo3-1-fast-t2v'], ['crun:google/veo3-1-t2v', 'google/veo3-1-fast-t2v']]) {
    assert.deepEqual(await dispatch(endpoint, name), { sent: [], recorded: ['REJECTED'] }, endpoint);
  }
  // An endpoint no music video model lists is never sent, even with a well-formed payload.
  assert.deepEqual(await dispatch('crun:google/veo3-t2v', 'google/veo3-t2v', VEO), { sent: [], recorded: ['REJECTED'] }, 'unlisted endpoint');
});

test('a payload that is not exactly the model’s own is never sent: another length, size, shape or sound, or a field too many or too few', async () => {
  for (const { id, endpoint } of CRUN_MODELS) {
    const name = endpoint.slice(5), good = PAYLOADS[name];
    const drift = [...Object.keys(good).map((key) => { const { [key]: _, ...rest } = good; return rest; }),
      { ...good, duration: good.duration === 8 ? 5 : 8 }, { ...good, duration: String(good.duration) }, { ...good, aspect_ratio: '1:1' },
      { ...good, resolution: '4k' }, { ...good, image_url: 'https://x.test/a.png' }, { ...good, prompt: ' padded ' }];
    for (const input of drift.filter((one) => id.startsWith('kling') || one.prompt !== ' padded ')) {
      assert.deepEqual(await dispatch(endpoint, name, input), { sent: [], recorded: ['REJECTED'] }, `${id} ${JSON.stringify(input)}`);
    }
  }
});

// The draft.
test('the draft keeps the chosen model, a change of model is a new form, and an old press still matches', async () => {
  const store = {};
  globalThis.window = { localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } } };
  try {
    const d = await import('../app/veyrnox/_components/music/video/VideoDraft.js');
    const form = { song: { versionId: ID(1), title: 't', audioUrl: 'u' }, part, lookId: null, look: 'l', mvMode: 'story', character: '', lyricGuide: true, board: { shots: ['a'], edited: [false] } };
    d.saveVideoDraft('a', { ...form, pressed: ID(2) });
    assert.equal(d.pressedWith('a', { ...form, modelId: null }), ID(2), 'no model is the default');
    assert.equal(d.pressedWith('a', { ...form, modelId: FAST }), null);
    d.saveVideoDraft('a', { ...form, modelId: FAST, pressed: ID(4) });
    assert.equal(d.readVideoDraft('a').modelId, FAST);
    assert.equal(d.pressedWith('a', { ...form, modelId: FAST }), ID(4));
    d.saveVideoDraft('a', { ...form, modelId: 'gone' });
    assert.equal(d.readVideoDraft('a').modelId, null, 'a model that is no longer offered reads as the default');
  } finally { delete globalThis.window; }
});

// The picker.
function picker(props, onButton) {
  const code = ts.transpileModule(read('app/veyrnox/_components/music/video/VideoModelChoice.jsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const mocks = {
    '../../../_lib/useCatalog': { useCatalog: () => ({ models: [{ id: LITE, credits: 23 }, { id: FAST, credits: 45 }, { id: 'kling-2.6-pro-kie', credits: 83 }, { id: 'veo-3.1-kie', credits: 338 }] }) },
    '../../../_lib/music/video/model.mjs': model,
    './VideoParts': { Money: 'b', useVideoText: () => ({ number: String, t: (key, values) => (values?.price ? `${values.price} per shot` : values ? `${key}(${Object.values(values).join('|')})` : key), credits: (n) => `${n} Credits` }) },
  };
  const out = { exports: {} };
  new Function('require', 'module', 'exports', code)((id) => mocks[id] ?? require(id), out, out.exports);
  const tree = out.exports.VideoModelChoice(props);
  onButton?.(tree.props.children[1].props.children);
  return renderToStaticMarkup(tree);
}
test('with the choice on every model shows its price and can be picked; off, the one model shows its price', () => {
  const picked = [];
  const on = picker({ choice: true, value: LITE, aspect: '9:16', onChoose: (id) => picked.push(id) }, (buttons) => buttons[1].props.onClick());
  assert.deepEqual(picked, [FAST]);
  const rows = on.split('<button').slice(1).map((row) => `${/aria-pressed="(\w+)"/.exec(row)[1]} ${row.slice(row.indexOf('>') + 1, row.indexOf('</button>')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}`);
  assert.equal(model.MUSIC_VIDEO_MODELS.length, 8, 'eight models, Veo 3.1 included');
  assert.equal(rows.length, 7, 'Hailuo makes only 16:9, so it is named below the seven 9:16 choices');
  assert.equal(rows[0], 'true Veo 3.1 Lite app.music.video.model.shot(8|720p) 23 Credits per shot');
  assert.equal(rows[1], 'false Veo 3.1 Fast app.music.video.model.shot(8|720p) 45 Credits per shot');
  assert.equal(rows[2], 'false Kling 2.6 Pro app.music.video.model.shot(5|1080p) 83 Credits per shot');
  assert.match(rows[5], /^false Wan 2\.5 app\.music\.video\.model\.shot\(5\|720p\)/);
  assert.equal(rows[6], 'false Veo 3.1 app.music.video.model.shot(8|720p) 338 Credits per shot', 'Veo 3.1 is a choice');
  const off = picker({ choice: false, value: LITE, aspect: '9:16' });
  assert.match(off, /Veo 3\.1 Lite<.*<b>23 Credits per shot/);
  assert.doesNotMatch(off, /Fast|<button/);
});

test('a model that cannot make the chosen shape is not a choice, and the list says which shape it makes', () => {
  const show = (aspect) => picker({ choice: true, value: LITE, aspect, onChoose() {} });
  const portrait = show('9:16'), landscape = show('16:9');
  assert.doesNotMatch(portrait.slice(0, portrait.lastIndexOf('</button>')), /Hailuo/);
  assert.match(portrait, /onlyShape\(MiniMax Hailuo 02\|16:9\)/);
  assert.match(landscape.slice(0, landscape.lastIndexOf('</button>')), /Hailuo/);
  assert.doesNotMatch(landscape, /onlyShape/);
});

test('the switch reaches the form, which falls back to the default while it is off', () => {
  assert.match(read('app/veyrnox/app/music/[[...path]]/page.js'), /models=\{appRuntimeFlag\('musicVideoModels'\)\}/);
  const page = read('app/veyrnox/_components/music/video/VideoNew.jsx');
  assert.match(page, /const modelOf = useCallback\(\(id, aspect\) => \(models \? modelForShape\(id, aspect\) : MUSIC_VIDEO_MODEL\), \[models\]\);/);
  assert.match(page, /model: model\.id, beat: beatBody/);
  // On in production and staging since 2026-12-21: 0716 and 0720 are live and the owner approved it.
  const flags = [...read('wrangler.jsonc').matchAll(/"APP_RUNTIME_FLAGS": "(.*)"/g)].map(m => JSON.parse(m[1].replace(/\\"/g, '"')));
  assert.equal(flags.length, 2);
  for (const f of flags) assert.equal(f.musicVideoModels, true);
});
