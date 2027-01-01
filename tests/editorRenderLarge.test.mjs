import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { editorRenderHandlers } from '../lib/editorRenderApi.js';
import { inspectEditorRender, inspectLargeEditorRender, EDITOR_LIBRARY_MAX_BYTES, EDITOR_RENDER_MAX_BYTES } from '../lib/editorRenderInspection.js';
import { presignPutUrl } from '../packages/adapters/r2.js';

const actor = '11111111-1111-4111-8111-111111111111', id = '22222222-2222-4222-8222-222222222222';
const now = Date.parse('2027-01-01T12:00:00Z'), key = `editor-renders/${actor}/${id}.mp4`;
const small = new Uint8Array(await readFile(new URL('./fixtures/editor-render-360p30.mp4', import.meta.url)));
Object.assign(process.env, { APP_ENV: 'development', PUBLIC_HOST: 'http://localhost:3000', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_test', SUPABASE_URL: 'http://127.0.0.1:54321' });

const box = (type, size) => { const bytes = new Uint8Array(size); new DataView(bytes.buffer).setUint32(0, size); bytes.set([...type].map(c => c.charCodeAt(0)), 4); return bytes; };
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
// A real video followed by an empty box: a valid file over the size that is read whole.
const large = join(small, box('free', EDITOR_RENDER_MAX_BYTES));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const reader = (bytes, seen = []) => async (start, end) => { seen.push(end - start + 1); return bytes.subarray(start, end + 1); };
const request = (method, data) => new Request('http://localhost:3000/api/v1/library/editor-renders', { method,
    headers: { 'x-veyrnox-auth-id': actor, 'x-request-id': crypto.randomUUID(), authorization: 'Bearer caller-only-token', origin: 'http://localhost:3000', 'content-type': 'application/json', 'Idempotency-Key': 'editor-save-request' },
    ...(data ? { body: JSON.stringify(data) } : {}) });
function setup(bytes, change = {}) {
    const calls = [], ranges = [], reserved = [], removed = [];
    const row = { id, label: 'Phone edit', r2_key: key, state: 'quarantined', created_at: new Date(now).toISOString(), sha256: sha(bytes), size_bytes: bytes.length, ...change.row };
    const handlers = editorRenderHandlers({ enabled: true, now: () => now, cfg: { supabaseUrl: 'https://database.test', serviceRoleKey: 'private-service-key' },
        r2cfg: { accountId: 'test', accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' },
        tenant: async (_request, _context, path, init) => { if (path.endsWith('reserve_editor_library_render')) { reserved.push(init.body); return { ...row, idempotent: false }; }
            if (path.endsWith('remove_editor_library_render')) { removed.push(init.body.p_id); return { id, removed: true }; } return { renders: [row] }; },
        call: async (name, args) => { calls.push({ name, args }); return name === 'consume_upload_request' ? { ok: true } : { id, state: 'stored', idempotent: false }; },
        signPut: async () => ({ url: 'https://storage.test/put', headers: {} }), signGet: async () => ({ url: 'https://storage.test/get', expires: 900 }),
        get: async () => ({ ok: true, response: new Response(bytes, { headers: { 'content-type': 'video/mp4', 'content-length': String(bytes.length) } }) }),
        range: async (url, start, end, total) => { assert.equal(url, 'https://storage.test/get'); assert.equal(total, row.size_bytes); ranges.push(end - start + 1); return bytes.subarray(start, end + 1); },
        ...change.handler });
    return { ...handlers, calls, ranges, reserved, removed };
}

test('a large export is measured from small reads and gives the same answer as reading it whole', async () => {
    const seen = [];
    assert.deepEqual(await inspectLargeEditorRender(reader(large, seen), large.length), { width: 640, height: 360, seconds: 1, frame_rate: 30 });
    assert.ok(seen.reduce((a, b) => a + b, 0) < 1024 * 1024, 'the whole file must not be read again');
});
test('a large file that is not one complete plain H.264 MP4 is refused', async () => {
    const size = 64;
    for (const bad of [join(small, box('moof', size)), large.subarray(0, large.length - 1), join(small, small), box('free', size), new Uint8Array(size)]) {
        assert.equal(await inspectLargeEditorRender(reader(bad), bad.length), null);
    }
    assert.equal(await inspectLargeEditorRender(reader(large), EDITOR_LIBRARY_MAX_BYTES + 1), null);
    assert.equal(await inspectLargeEditorRender(async () => { throw new Error('storage'); }, large.length), null);
    const timing = large.slice(), stts = Buffer.from(small).indexOf('stts'); new DataView(timing.buffer).setUint32(stts + 16, 1);
    assert.equal(await inspectLargeEditorRender(reader(timing), timing.length), null);
});
test('a large upload is hashed as it streams, inspected in parts and then stored', async () => {
    const h = setup(large), response = await h.inspectSaved(request('POST'), id);
    assert.equal(response.status, 200); assert.equal((await response.json()).state, 'stored');
    assert.deepEqual(h.calls.at(-1), { name: 'record_editor_render_inspection', args: { p_id: id, p_sha256: sha(large), p_size_bytes: large.length, p_width: 640, p_height: 360, p_seconds: 1, p_frame_rate: 30 } });
    assert.ok(h.ranges.length > 0);
});
test('checking a large upload costs the allowance of its size, and nothing is read once that is spent', async () => {
    const cost = async size => { let asked = 0, read = 0;
        const h = setup(large, { row: { size_bytes: size }, handler: { call: async () => ({ ok: ++asked <= 60 }), get: async () => { read++; return { ok: false }; } } });
        const statuses = []; for (let n = 0; n < 4; n++) statuses.push((await h.inspectSaved(request('POST'), id)).status);
        return { statuses, read }; };
    assert.deepEqual(await cost(EDITOR_LIBRARY_MAX_BYTES), { statuses: [409, 409, 409, 429], read: 3 });
    assert.deepEqual(await cost(1000), { statuses: [409, 409, 409, 409], read: 4 });
});
test('a large upload with the wrong bytes or the wrong length is never stored', async () => {
    const wrong = setup(large, { row: { sha256: 'a'.repeat(64) } }), short = setup(large, { handler: { get: async () => ({ ok: true,
        response: new Response(large.subarray(0, large.length - 1), { headers: { 'content-type': 'video/mp4', 'content-length': String(large.length) } }) }) } });
    for (const [h, status, code] of [[wrong, 400, 'RENDER_MISMATCH'], [short, 409, 'UPLOAD_INCOMPLETE']]) {
        const response = await h.inspectSaved(request('POST'), id);
        assert.equal(response.status, status); assert.equal((await response.json()).error.code, code);
        assert.equal(h.ranges.length, 0); assert.equal(h.calls.some(c => c.name === 'record_editor_render_inspection'), false);
    }
    assert.deepEqual([wrong.removed, short.removed], [[id], []], 'bytes that can never pass are let go; an unfinished read may be tried again');
});

// The uploader writes the sample tables. `at` counts 4-byte words from the version word; `track` 0 is the video.
const word = (bytes, name, at, value, track = 0) => {
    const copy = bytes.slice(), text = Buffer.from(small).toString('latin1'); let place = -1;
    for (let n = 0; n <= track; n++) place = text.indexOf(name, place + 1);
    assert.ok(place > 0, name);
    new DataView(copy.buffer).setUint32(place + 4 + at * 4, value); return copy;
};
const samples = () => { const at = Buffer.from(small).indexOf('stsz'); return new DataView(small.buffer, small.byteOffset).getUint32(at + 12); };
/** The fixture's answer for a file said to be 500 MiB, holding only what the fixture holds. */
const sparse = (bytes, seen) => async (start, end) => {
    seen.push(end - start + 1);
    if (end - start + 1 > 8 * 1024 * 1024) throw new Error('a test must not allocate this');
    const out = new Uint8Array(end - start + 1); out.set(bytes.subarray(start, Math.min(end + 1, bytes.length))); return out;
};
const padded = bytes => { const head = new Uint8Array(8); new DataView(head.buffer).setUint32(0, EDITOR_LIBRARY_MAX_BYTES - bytes.length); head.set([...'free'].map(c => c.charCodeAt(0)), 4); return join(bytes, head); };
test('a file that claims huge pictures never makes the check hold them', async () => {
    const seen = [];
    assert.deepEqual(await inspectLargeEditorRender(sparse(padded(small), seen), EDITOR_LIBRARY_MAX_BYTES), { width: 640, height: 360, seconds: 1, frame_rate: 30 });
    const unhandled = []; const note = error => unhandled.push(error); process.on('unhandledRejection', note);
    for (const length of [9 * 1024 * 1024, 400 * 1024 * 1024, 499 * 1024 * 1024]) {
        const claims = sample => inspectLargeEditorRender(sparse(word(padded(small), 'stsz', 3 + sample, length), seen), EDITOR_LIBRARY_MAX_BYTES);
        assert.equal(await claims(0), null, `first, ${length}`);
        await claims(samples() - 1);
    }
    await new Promise(done => setTimeout(done, 20)); process.off('unhandledRejection', note);
    assert.deepEqual(unhandled, []);
    assert.ok(Math.max(...seen) <= 8 * 1024 * 1024, 'no single read may be larger than the limit');
});
test('sample tables that are too long or point outside the file are refused by both checks', async () => {
    const outside = word(large, 'stsz', 3 + 5, 0xfffffff0), chunk = word(large, 'stco', 2, large.length - 10);
    const times = word(large, 'stts', 2, 3_000_000), count = word(large, 'stsz', 2, 70_000), none = word(large, 'stsz', 2, 0);
    for (const [name, bad] of Object.entries({ outside, chunk, times, count, none })) {
        assert.equal(await inspectLargeEditorRender(reader(bad), bad.length), null, name);
        assert.equal(await inspectEditorRender(bad.slice(0, small.length)), null, `${name}, read whole`);
    }
});
test('a storage fault while a large file is checked asks for another try and keeps the upload', async () => {
    const broken = setup(large, { handler: { range: async () => { throw new Error('storage'); } } });
    const response = await broken.inspectSaved(request('POST'), id);
    assert.equal(response.status, 503); assert.equal((await response.json()).error.code, 'STORAGE_UNAVAILABLE'); assert.deepEqual(broken.removed, []);
    const bad = setup(word(large, 'stts', 2, 3_000_000)), refused = await bad.inspectSaved(request('POST'), id);
    assert.equal(refused.status, 400); assert.equal((await refused.json()).error.code, 'INVALID_RENDER'); assert.deepEqual(bad.removed, [id]);
});
test('the real upload link signs a save of any allowed size and no other upload over 100 MiB', async () => {
    const h = setup(small, { handler: { signPut: presignPutUrl } });
    for (const size_bytes of [1, 101 * 1024 * 1024, 175_000_000, EDITOR_LIBRARY_MAX_BYTES]) {
        const response = await h.reserve(request('POST', { label: 'Phone edit', sha256: 'a'.repeat(64), size_bytes, rights_confirmed: true }));
        assert.equal(response.status, 200, String(size_bytes)); assert.match((await response.json()).upload_url, /X-Amz-SignedHeaders=content-length/);
    }
    const cfg = { accountId: 'test', accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' };
    await assert.rejects(presignPutUrl('k', 'video/mp4', 900, cfg, 100 * 1024 * 1024 + 1), /invalid upload size/);
});
test('a save may be up to 500 MiB and not a byte more', async () => {
    assert.equal(EDITOR_LIBRARY_MAX_BYTES, 500 * 1024 * 1024);
    const body = size_bytes => ({ label: 'Phone edit', sha256: 'a'.repeat(64), size_bytes, rights_confirmed: true });
    const h = setup(small);
    assert.equal((await h.reserve(request('POST', body(EDITOR_LIBRARY_MAX_BYTES)))).status, 200);
    assert.equal(h.reserved[0].p_size_bytes, EDITOR_LIBRARY_MAX_BYTES);
    assert.equal((await h.reserve(request('POST', body(EDITOR_LIBRARY_MAX_BYTES + 1)))).status, 400);
    assert.equal(h.reserved.length, 1);
});
test('a save that the phone stops while it is checked is neither stored nor removed', async () => {
    const stop = new AbortController(), stopped = () => new Request(request('POST'), { signal: stop.signal });
    const whileHashing = setup(large, { handler: { get: async () => { stop.abort(); return { ok: true, response: new Response(large, { headers: { 'content-type': 'video/mp4', 'content-length': String(large.length) } }) }; } } });
    assert.equal((await whileHashing.inspectSaved(stopped(), id)).ok, false);
    assert.deepEqual(whileHashing.ranges, []);

    const later = new AbortController();
    const whileReading = setup(large, { handler: { range: async (_url, start, end) => { later.abort(); return large.subarray(start, end + 1); } } });
    assert.equal((await whileReading.inspectSaved(new Request(request('POST'), { signal: later.signal }), id)).ok, false);
    for (const h of [whileHashing, whileReading]) {
        assert.deepEqual(h.removed, []);
        assert.ok(!h.calls.some(call => call.name === 'record_editor_render_inspection'));
    }
});
