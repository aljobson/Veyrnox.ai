import test from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_UPLOAD_TYPES, uploadKeyFor } from '../lib/uploadSource.js';

// presignPutUrl signs content-type but NOT Content-Length, so R2 accepts an
// object of any size under a signature minted for a declared 1 KB. The range
// read is the first moment anyone sees the real size; these pin that it is
// actually checked there.

const AUTH = '11111111-2222-3333-4444-555555555555';
const UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
// A valid IHDR (64 x 64): admission now requires an image's canvas to be proven, not just its signature.
const PNG = new Uint8Array(24);
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
new DataView(PNG.buffer).setUint32(16, 64); new DataView(PNG.buffer).setUint32(20, 64);
const CFG = { accountId: 'a', accessKeyId: 'k', secretAccessKey: 's', bucket: 'b', jurisdiction: 'eu' };
const KEY = uploadKeyFor(AUTH, 'image/png', UUID).key;
const CAP = ALLOWED_UPLOAD_TYPES['image/png'].maxBytes;

function stubFetch(total, status = 206) {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(PNG, {
        status,
        headers: total == null ? {} : { 'content-range': `bytes 0-15/${total}` },
    });
    return () => { globalThis.fetch = realFetch; };
}

const { resolveUploadedSource } = await import('../lib/resolveSource.js');

test('an object larger than its type cap is refused', async () => {
    const restore = stubFetch(CAP + 1);
    try {
        const out = await resolveUploadedSource(AUTH, KEY, CFG);
        assert.equal(out.ok, false);
        assert.equal(out.error, 'upload_too_large');
    } finally { restore(); }
});

test('a 5 GB video under a 1 KB declaration never reaches a provider', async () => {
    const restore = stubFetch(5 * 1024 * 1024 * 1024);
    try {
        assert.equal((await resolveUploadedSource(AUTH, KEY, CFG)).error, 'upload_too_large');
    } finally { restore(); }
});

test('an object at exactly the cap is allowed', async () => {
    const restore = stubFetch(CAP);
    try {
        const out = await resolveUploadedSource(AUTH, KEY, CFG);
        assert.equal(out.ok, true, 'the boundary is inclusive');
        assert.equal(out.field, 'image_url');
    } finally { restore(); }
});

test('a 206 with no parseable total is refused rather than assumed small', async () => {
    const restore = stubFetch(null, 206);
    try {
        assert.equal((await resolveUploadedSource(AUTH, KEY, CFG)).error, 'source_unreadable');
    } finally { restore(); }
});

test('ownership is still checked before any network call', async () => {
    let called = false;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { called = true; return new Response(PNG, { status: 206 }); };
    try {
        const other = '99999999-8888-7777-6666-555555555555';
        const out = await resolveUploadedSource(other, KEY, CFG);
        assert.equal(out.error, 'source_not_found');
        assert.equal(called, false, 'a key that is not ours must not cost a round trip');
    } finally { globalThis.fetch = realFetch; }
});

test('a 200 response without a total keeps the old single-file tolerance but reports no proven size', async () => {
    const restore = stubFetch(null, 200);
    try {
        const out = await resolveUploadedSource(AUTH, KEY, CFG);
        assert.equal(out.ok, true, 'one file must not start failing because a response lacks Content-Length');
        assert.equal(out.sizeBytes, null, 'the prefix length is never reported as the size; several references demand a proven size');
    } finally { restore(); }
});
test('a 200 response uses Content-Length and enforces the same per-file bound', async () => {
    const original = globalThis.fetch;
    try {
        for (const total of [PNG.length, CAP + 1]) {
            globalThis.fetch = async () => new Response(PNG, {headers: {'content-length': String(total)}});
            const result = await resolveUploadedSource(AUTH, KEY, CFG);
            if (total > CAP) assert.equal(result.error, 'upload_too_large');
            else { assert.equal(result.ok, true); assert.equal(result.sizeBytes, PNG.length); }
        }
    } finally { globalThis.fetch = original; }
});

// C-2: a JPEG whose frame header sits behind more than DIMENSION_BYTES of
// metadata (a C2PA manifest is split into many APP11 segments).
function bigJpeg(metadataBytes, width = 1024, height = 768) {
    const segments = [];
    for (let left = metadataBytes; left > 0;) {
        const body = Math.min(left, 65533);
        const seg = new Uint8Array(4 + body);
        seg.set([0xff, 0xeb, ((body + 2) >> 8) & 0xff, (body + 2) & 0xff]);
        segments.push(seg);
        left -= body;
    }
    const sof = new Uint8Array([0xff, 0xc0, 0, 17, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    const parts = [new Uint8Array([0xff, 0xd8]), ...segments, sof, new Uint8Array(4096)];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
}

function serveRanges(file) {
    const realFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (_url, init) => {
        const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.Range);
        const start = Number(from); const end = Math.min(Number(to), file.length - 1);
        requests.push([start, end]);
        return new Response(file.slice(start, end + 1), { status: 206, headers: { 'content-range': `bytes ${start}-${end}/${file.length}` } });
    };
    return { requests, restore: () => { globalThis.fetch = realFetch; } };
}

const JPEG_KEY = uploadKeyFor(AUTH, 'image/jpeg', UUID).key;

test('C-2: a JPEG frame header past the first 128 KB is found by following segment lengths', async () => {
    const { DIMENSION_BYTES, JPEG_DIMENSION_MAX_BYTES } = await import('../lib/uploadSource.js');
    const file = bigJpeg(300 * 1024);
    const { requests, restore } = serveRanges(file);
    try {
        const out = await resolveUploadedSource(AUTH, JPEG_KEY, CFG);
        assert.equal(out.ok, true, out.error);
        assert.deepEqual(out.dimensions, { width: 1024, height: 768 });
        assert.deepEqual(requests[0], [0, DIMENSION_BYTES - 1]);
        assert.ok(requests.length >= 2 && requests.length <= 4, `${requests.length} reads`);
        for (let i = 1; i < requests.length; i += 1) assert.equal(requests[i][0], requests[i - 1][1] + 1, 'contiguous reads');
        assert.ok(requests.at(-1)[1] < JPEG_DIMENSION_MAX_BYTES);
    } finally { restore(); }
});

test('C-2: a JPEG frame header beyond about 1 MiB is still refused, without reading past the cap', async () => {
    const { JPEG_DIMENSION_MAX_BYTES } = await import('../lib/uploadSource.js');
    const file = bigJpeg(JPEG_DIMENSION_MAX_BYTES + 64 * 1024);
    const { requests, restore } = serveRanges(file);
    try {
        const out = await resolveUploadedSource(AUTH, JPEG_KEY, CFG);
        assert.equal(out.error, 'upload_unreadable');
        assert.ok(requests.every(([, end]) => end < JPEG_DIMENSION_MAX_BYTES), 'no byte past the cap is requested');
    } finally { restore(); }
});

test('C-2: a small JPEG and a broken follow-up read keep the old answers', async () => {
    const small = bigJpeg(1000);
    let served = serveRanges(small);
    try {
        const out = await resolveUploadedSource(AUTH, JPEG_KEY, CFG);
        assert.equal(out.ok, true);
        assert.equal(served.requests.length, 1, 'one read when the frame is in the first window');
    } finally { served.restore(); }

    const file = bigJpeg(300 * 1024);
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async (_url, init) => {
        calls += 1;
        if (calls > 1) return new Response(new Uint8Array(10), { status: 200 });
        const end = Number(/-(\d+)$/.exec(init.headers.Range)[1]);
        return new Response(file.slice(0, end + 1), { status: 206, headers: { 'content-range': `bytes 0-${end}/${file.length}` } });
    };
    try {
        assert.equal((await resolveUploadedSource(AUTH, JPEG_KEY, CFG)).error, 'upload_unreadable', 'a non-206 follow-up is not trusted');
        assert.equal(calls, 2);
    } finally { globalThis.fetch = realFetch; }
});
