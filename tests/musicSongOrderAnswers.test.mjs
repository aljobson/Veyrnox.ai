import test from 'node:test';
import assert from 'node:assert/strict';

// A song window drops an unanswered order only on an answer that means its price is dead (useMusicOrder.js), and
// `revision_conflict` is one. So a song file that cannot be read for a moment must not be reported as a changed song:
// the first press may still be on its way to being charged.

Object.assign(process.env, {
  SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture',
  R2_ACCOUNT_ID: 'fixture', R2_ACCESS_KEY_ID: 'fixture', R2_SECRET_ACCESS_KEY: 'fixture', R2_BUCKET: 'fixture',
  MUSIC_RUNTIME_FLAGS: JSON.stringify({ ui: true, schema: true, library: true, generation: true, dispatch: true, stems: true, targetStems: true, trackAdd: true }),
});

const SONG = '123e4567-e89b-42d3-a456-426614174000';
const QUOTE = '323e4567-e89b-42d3-a456-426614174000';
const USER = '223e4567-e89b-42d3-a456-426614174000';
const SECONDS = 30;

const ROUTES = {
  'Get stems': await import('../app/api/v1/music/songs/[id]/stems/route.js'),
  Isolate: await import('../app/api/v1/music/songs/[id]/target-stems/route.js'),
  'Add vocals': await import('../app/api/v1/music/songs/[id]/track-adds/route.js'),
};

/** A silent WAV, 8 kHz mono 16-bit, as the file store serves it. */
function wav(seconds) {
  const sound = seconds * 16_000;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + sound, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24); head.writeUInt32LE(16_000, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(sound, 40);
  return new Response(head, { status: 206, headers: { 'content-range': `bytes 0-43/${44 + sound}` } });
}

/** The start of a long MP3. Its length is only known once the rest has been read too. */
function mp3Start(size) {
  const start = Buffer.alloc(size);
  for (let at = 0; at + 4 <= size; at += 417) start.writeUInt32BE(0xfffb9000, at);
  return new Response(start, { status: 206, headers: { 'content-range': `bytes 0-${size - 1}/${10 * size}` } });
}

/** Presses Confirm against the real route. Only the database and the file store are pretend. */
async function confirm(t, { POST }, readFile, type = 'audio/wav') {
  const asked = [];
  let reads = 0;
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { hostname, pathname } = new URL(url);
    if (hostname !== 'fixture.supabase.co') return readFile(reads += 1, init);
    asked.push(pathname.split('/').pop());
    return Response.json({ ok: true, r2_key: 'songs/one', mime_type: type, source_duration_seconds: SECONDS, source_size_bytes: 44 + SECONDS * 16_000, request_id: QUOTE, job_id: QUOTE, state: 'queued' });
  });
  const response = await POST(new Request('https://fixture.invalid/', {
    method: 'POST', headers: { 'x-veyrnox-auth-id': USER, 'content-type': 'application/json' },
    body: JSON.stringify({ quote_id: QUOTE, idempotency_key: `tool.${QUOTE}` }),
  }), { params: Promise.resolve({ id: SONG }) });
  return { status: response.status, error: (await response.json()).error, charged: asked.some((name) => name.startsWith('music_submit_')) };
}

for (const [tool, route] of Object.entries(ROUTES)) {
  test(`${tool}: a file that cannot be read for a moment is not called a changed song`, async (t) => {
    for (const readFile of [() => { throw new Error('connection reset'); }, () => new Response('', { status: 500 })]) {
      assert.deepEqual(await confirm(t, route, readFile), { status: 400, error: 'source_unavailable', charged: false });
      t.mock.restoreAll();
    }
  });
}

for (const tool of ['Isolate', 'Add vocals']) {
  test(`${tool}: a song that can only be read in part for a moment is not called a changed song`, async (t) => {
    const readFile = (read, { headers }) => {
      if (read > 1) throw new Error('connection reset');
      return mp3Start(Number(/-(\d+)$/.exec(headers.Range)[1]) + 1);
    };
    assert.deepEqual(await confirm(t, ROUTES[tool], readFile, 'audio/mpeg'), { status: 400, error: 'source_unavailable', charged: false });
  });

  test(`${tool}: a file of another length is still a changed song`, async (t) => {
    assert.deepEqual(await confirm(t, ROUTES[tool], () => wav(SECONDS + 1)), { status: 409, error: 'revision_conflict', charged: false });
  });

  test(`${tool}: the song as it was priced is ordered`, async (t) => {
    const { error, charged } = await confirm(t, ROUTES[tool], () => wav(SECONDS));
    assert.deepEqual({ error, charged }, { error: undefined, charged: true });
  });
}
