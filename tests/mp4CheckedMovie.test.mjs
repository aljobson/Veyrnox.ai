import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkedMovie } from '../lib/mp4CheckedMovie.js';
import { inspectEditorRender, inspectLargeEditorRender } from '../lib/editorRenderInspection.js';

// Each crafted file below once cost the check minutes of work or hundreds of megabytes, from a file of about 12 KB.
const small = new Uint8Array(await readFile(new URL('./fixtures/editor-render-360p30.mp4', import.meta.url)));
const ANSWER = { width: 640, height: 360, seconds: 1, frame_rate: 30 }, ALL = 0xffffffff, SOON_MS = 2000;
const u32 = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);
const put = (bytes, at, value) => { const copy = bytes.slice(); new DataView(copy.buffer).setUint32(at, value); return copy; };
const find = (bytes, name, from = 0) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).indexOf(name, from);
const words = (...values) => values.reduce((bytes, value, n) => put(bytes, n * 4, value), new Uint8Array(values.length * 4));
const join = (...parts) => new Uint8Array(Buffer.concat(parts));
const box = (type, ...body) => { const content = join(...body); return join(words(8 + content.length), Buffer.from(type, 'latin1'), content); };
/** The fixture with one more box at the end of its movie box, or of its first track, and the media where the index says. */
function withBox(child, { inTrack = false } = {}) {
    const movie = find(small, 'moov') - 4, holder = inTrack ? find(small, 'trak') - 4 : movie, end = holder + u32(small, holder);
    let file = join(small.subarray(0, end), child, small.subarray(end));
    for (const at of new Set([movie, holder])) file = put(file, at, u32(file, at) + child.length);
    const movieEnd = movie + u32(file, movie);
    for (let at = find(file, 'stco'); at > 0 && at < movieEnd; at = find(file, 'stco', at + 4)) {
        if (at >= end && at < end + child.length) continue;
        for (let n = 0; n < u32(file, at + 8); n++) file = put(file, at + 12 + n * 4, u32(file, at + 12 + n * 4) + child.length);
    }
    return file;
}
async function both(file) {
    const from = performance.now();
    const answers = [await inspectEditorRender(file), await inspectLargeEditorRender(async (start, end) => file.subarray(start, end + 1), file.length)];
    assert.ok(performance.now() - from < SOON_MS, 'a crafted file may not hold the check up');
    assert.deepEqual(answers[0], answers[1], 'the small and the large check must agree');
    return answers[0];
}
const movieOf = file => { const at = find(file, 'moov') - 4; return file.subarray(at, at + u32(file, at)); };

test('fragments hidden where only a demuxer looks are never read', async () => {
    const holder = withBox(box('sinf', box('stbl'), box('mvex')), { inTrack: true });
    const run = box('moof', box('traf', box('tfhd', words(0x020038, 1, 512, 100, 0)), box('trun', words(0, ALL))));
    const index = box('tfra', words(0, 1, 0, 1, 0, holder.length + 8), new Uint8Array(3));
    const file = join(holder, box('free', run, box('mfra', index, box('mfro', words(0, 24 + index.length)))));
    assert.deepEqual(await both(file), ANSWER);
    assert.equal(find(checkedMovie(movieOf(file), file.length).bytes, 'sinf'), -1);
    assert.equal(await both(withBox(box('mvex'))), null, 'a movie that says it is fragmented is refused');
});
test('a count of samples in a chunk that no file could hold is refused', async () => {
    const runs = find(small, 'stsc');
    for (const perChunk of [0, 31, 100_000_000, ALL]) assert.equal(await both(put(small, runs + 16, perChunk)), null, String(perChunk));
    for (const first of [0, 2, ALL]) assert.equal(await both(put(small, runs + 12, first)), null, `first chunk ${first}`);
});
test('metadata is never parsed, whatever it counts or is called', async () => {
    assert.deepEqual(await both(withBox(box('meta', words(0), box('keys', words(0, ALL), words(0, 0))))), ANSWER);
    assert.deepEqual(await both(withBox(box('udta', box('name', Buffer.from('my stco co64 stbl_stts mvex video'))))), ANSWER);
});
test('a table that is there twice, missing, or of a kind the check does not read is refused', async () => {
    const at = find(small, 'stts'), rename = (from, to) => { const copy = small.slice(); copy.set(Buffer.from(to, 'latin1'), find(small, from)); return copy; };
    assert.ok(at > 0);
    for (const [from, to] of [['stts', 'free'], ['stsz', 'stz2'], ['stsc', 'stts'], ['stco', 'free'], ['stsd', 'free'], ['stbl', 'free'], ['hdlr', 'free']]) {
        assert.equal(await both(rename(from, to)), null, `${from} as ${to}`);
    }
});
test('the copy keeps every size and position, and the original is not touched', () => {
    const movie = movieOf(small), before = movie.slice(), { bytes: clean, tracks } = checkedMovie(movie, small.length);
    assert.equal(tracks, 2); assert.equal(clean.length, movie.length); assert.deepEqual(movie, before);
    for (const name of ['trak', 'stsd', 'avcC', 'stsz', 'stco']) assert.equal(find(clean, name), find(movie, name), name);
    assert.equal(find(clean, 'udta'), -1);
    assert.equal(checkedMovie(movie.subarray(0, movie.length - 1), small.length), null);
});

const at = (file, name, from = 0) => { const start = find(file, name, from) - 4; return [start, start + u32(file, start)]; };
const part = name => small.subarray(...at(small, name));
/** A movie box of one picture track with these tables, described as the fixture is. */
function pictures({ sizes = 30, timed = sizes, offsets = [100], perChunk = sizes, last = 0 }) {
    const tables = box('stbl', part('stsd'), box('stts', words(0, 1, timed, 1)), box('stsz', words(0, 1, sizes)),
        box('stsc', last ? words(0, 2, 1, perChunk, 1, offsets.length, last, 1) : words(0, 1, 1, perChunk, 1)), box('stco', words(0, offsets.length, ...offsets)));
    return box('moov', part('mvhd'), box('trak', part('tkhd'), box('mdia', part('mdhd'), part('hdlr'), box('minf', tables))));
}
test('timing for samples that have no size of their own is refused', async () => {
    const size = 1_000_000;
    assert.ok(checkedMovie(pictures({}), size));
    assert.equal(checkedMovie(pictures({ sizes: 1, timed: 36_000, offsets: Array(36_000).fill(100) }), size), null);
    const timing = find(small, 'stts'), count = u32(small, timing + 12);
    for (const other of [count - 1, count + 1]) assert.equal(await both(put(small, timing + 12, other)), null, String(other));
});
test('the longest film may be one chunk, and no more work than that is allowed', () => {
    const size = 1_000_000;
    assert.ok(checkedMovie(pictures({ sizes: 36_000 }), size));
    assert.equal(checkedMovie(pictures({ sizes: 60_000 }), size), null);
    // A last chunk that says it holds far more than is left costs the reader what it says.
    assert.equal(checkedMovie(pictures({ sizes: 38_700 + 21_300, perChunk: 1, offsets: Array(21_301).fill(100), last: 60_000 }), size), null);
    assert.ok(checkedMovie(pictures({ sizes: 60_000, perChunk: 600, offsets: Array(100).fill(100) }), size));
});
test('pictures without their configuration are refused, not searched for it', async () => {
    const copy = small.slice(); copy.set(Buffer.from('free'), find(small, 'avcC'));
    assert.equal(await both(copy), null);
});
test('only unit lengths and types are read from the first picture', async () => {
    const first = u32(small, find(small, 'stco') + 12), sizes = find(small, 'stsz'), length = u32(small, sizes + 16);
    const width = (small[find(small, 'avcC') + 8] & 3) + 1, types = [];
    for (let from = first; from < first + length;) { types.push(from + width); from += width + u32(small, from + width - 4); }
    const key = types.find(unit => (small[unit] & 31) === 5), plain = small.slice(); plain[key] = plain[key] & 0xe0 | 1;
    assert.ok(key); assert.equal(await both(plain), null, 'a first picture that needs an earlier one is refused');
    // One message of 7 MB before the picture: copying it out byte by byte took about 500 MB for a file of 24 MB.
    const message = new Uint8Array(7_000_000), moved = small.length; message.set(words(message.length - 4)); message[4] = 6;
    const picture = small.subarray(first, first + length), media = box('mdat', message, picture);
    let file = join(small, media); file = put(file, sizes + 16, message.length + length);
    const chunks = find(small, 'stco'), runs = find(small, 'stsc');
    assert.ok(u32(small, chunks + 8) >= 1 && u32(small, runs + 8) >= 1);
    file = put(file, chunks + 12, moved + 8);
    const from = process.memoryUsage().rss; await both(file);
    assert.ok(process.memoryUsage().rss - from < 60_000_000, 'the picture data may not be copied');
});
test('a track that the demuxer would leave out is not let through unseen', async () => {
    const sound = find(small, 'soun'), media = at(small, 'mdia', find(small, 'mdia') + 4), [name, nameEnd] = at(small, 'hdlr', media[0]), [info, infoEnd] = at(small, 'minf', media[0]);
    assert.ok(name < sound && sound < nameEnd && nameEnd === info && infoEnd <= media[1]);
    const file = small.slice(); file.set(small.subarray(info, infoEnd), name); file.set(small.subarray(name, nameEnd), name + infoEnd - info);
    assert.equal(await both(file), null);
});
