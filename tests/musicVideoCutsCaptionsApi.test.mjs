import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMusicVideoQuote } from '../lib/musicVideoInput.js';
import { postMusicVideoQuote } from '../lib/musicVideoApi.js';
import { screenMusicVideoText } from '../lib/musicVideoScreening.js';

const A = '11111111-1111-4111-8111-111111111111', C = '33333333-3333-4333-8333-333333333333';
const base = { version_id: A, start_ms: 0, length_seconds: 21, aspect: '9:16', look: 'look', shots: ['one', 'two', 'three'] };
const captions = [{ text: 'first line', start_ms: 500, end_ms: 2500 }, { text: 'second line', start_ms: 3000, end_ms: 5000 }];
const shaped = { ...base, cuts_ms: [7017, 14034], captions, caption_style: 'middle' };

test('the quote body may carry cuts and captions within the shared bounds', () => {
  const parsed = parseMusicVideoQuote(shaped);
  assert.deepEqual([parsed.cutsMs, parsed.captions, parsed.captionStyle], [[7017, 14034], captions, 'middle']);
  const plain = parseMusicVideoQuote(base);
  assert.deepEqual([plain.ok, plain.cutsMs, plain.captions, plain.captionStyle], [true, null, null, null]);
  assert.equal(parseMusicVideoQuote({ ...base, cuts_ms: [7017, 14034] }).ok, true);
  for (const [name, body] of [
    ['short first segment', { ...base, cuts_ms: [1999, 9000] }],
    ['long last segment', { ...base, cuts_ms: [6000, 12999] }],
    ['wrong count', { ...base, cuts_ms: [7000] }],
    ['not increasing', { ...base, cuts_ms: [9000, 9000] }],
    ['fraction', { ...base, cuts_ms: [7000.5, 14000] }],
    ['one shot', { ...base, length_seconds: 8, shots: ['one'], cuts_ms: [] }],
    ['style alone', { ...base, caption_style: 'top' }],
    ['captions alone', { ...base, captions }],
    ['unknown style', { ...base, captions, caption_style: 'side' }],
    ['empty captions', { ...base, captions: [], caption_style: 'top' }],
    ['eleven captions', { ...base, captions: Array.from({ length: 11 }, (_, i) => ({ text: 'x', start_ms: i * 1000, end_ms: i * 1000 + 600 })), caption_style: 'top' }],
    ['too short', { ...base, captions: [{ text: 'x', start_ms: 0, end_ms: 499 }], caption_style: 'top' }],
    ['overlap', { ...base, captions: [{ text: 'x', start_ms: 0, end_ms: 1000 }, { text: 'y', start_ms: 999, end_ms: 2000 }], caption_style: 'top' }],
    ['past the end', { ...base, captions: [{ text: 'x', start_ms: 20000, end_ms: 21001 }], caption_style: 'top' }],
    ['line break', { ...base, captions: [{ text: 'a\nb', start_ms: 0, end_ms: 1000 }], caption_style: 'top' }],
    ['extra key', { ...base, captions: [{ text: 'x', start_ms: 0, end_ms: 1000, y: 0.1 }], caption_style: 'top' }],
  ]) assert.deepEqual(parseMusicVideoQuote(body), { ok: false, error: 'invalid_request' }, name);
});

async function quote(body, { screen = { ok: true } } = {}) {
  const steps = [];
  const response = await postMusicVideoQuote(new Request('https://veyrnox.test/api/v1/music/videos/quote', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': A }, body: JSON.stringify(body),
  }), {
    env: { APP_RUNTIME_FLAGS: '{"musicVideo":true}', OPENAI_API_KEY: 'k' },
    dbcfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' },
    r2cfg: { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' },
    call: async (rpc, args) => {
      steps.push([rpc, args]);
      return { consume_upload_request: { ok: true }, music_video_song_source: { ok: true, r2_key: 'k', lyrics: null },
        music_video_quote: { ok: true, quote_id: C, shots: 3, shot_credits: 40, join_credits: 10, total_credits: 130, lines: [], balance: 500, affordable: true, expires_at: 'x' } }[rpc];
    },
    measure: async () => ({ ok: true, durationMs: 60000 }),
    screen: async (text) => { steps.push(['screen', text]); return screen; },
  });
  return { status: response.status, body: await response.json(), steps };
}

test('caption lines are screened with the look and shots, and reach only the twelve-argument quote', async () => {
  const r = await quote(shaped);
  assert.equal(r.status, 200);
  assert.deepEqual(r.steps.find(([name]) => name === 'screen')[1].captions, ['first line', 'second line']);
  const args = r.steps.find(([name]) => name === 'music_video_quote')[1];
  assert.deepEqual([args.p_cuts_ms, args.p_captions, args.p_caption_style], [[7017, 14034], captions, 'middle']);
  const plain = await quote(base);
  const plainArgs = plain.steps.find(([name]) => name === 'music_video_quote')[1];
  assert.deepEqual(Object.keys(plainArgs).filter((k) => /cuts|caption/.test(k)), [], 'nine-argument call without the fields');
  assert.equal(plain.steps.find(([name]) => name === 'screen')[1].captions, undefined);
});

test('a refused caption charges nothing and names only the field', async () => {
  const r = await quote(shaped, { screen: { ok: false, error: 'text_refused', field: 'caption' } });
  assert.deepEqual([r.status, r.body], [422, { error: 'text_refused', field: 'caption' }]);
  assert.ok(!r.steps.some(([name]) => name === 'music_video_quote'));
});

test('screening sends every caption line as its own string and maps a flag to the caption field', async () => {
  let sent;
  const fetcher = async (_url, init) => {
    sent = JSON.parse(init.body).input;
    return Response.json({ results: sent.map((text) => ({ flagged: text === 'bad line' })) });
  };
  const saved = console.error; console.error = () => {};
  try {
    const answer = await screenMusicVideoText({ look: 'l', shots: [{ ordinal: 1, text: 's' }], captions: ['ok line', 'bad line'] }, { env: { OPENAI_API_KEY: 'k' }, fetcher });
    assert.deepEqual(sent.slice(-2), ['ok line', 'bad line']);
    assert.deepEqual(answer, { ok: false, error: 'text_refused', field: 'caption' });
  } finally { console.error = saved; }
});
