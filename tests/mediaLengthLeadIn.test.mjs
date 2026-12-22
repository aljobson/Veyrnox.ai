// UAT 22 Dec M-2 / N-4: fal compose (the Auto Short stitch) starts its video track one frame late, written as an
// edit list of two entries: an empty edit of ~42 ms, then the media. Smart Cut and media-info refused every Auto Short
// as unreadable. One short lead-in is now read and counted in the length; longer or repeated delays, and fragmented
// files, are still refused, and lip-sync visual coverage stays unknown for such a file (refused before payment).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mp4Info } from '../lib/mediaLength.js';
import { capabilityFor, checkSource } from '../lib/modelCapabilities.js';

const box = (type, ...parts) => {
    const payload = Buffer.concat(parts);
    const h = Buffer.alloc(8); h.writeUInt32BE(8 + payload.length, 0); h.write(type, 4, 'latin1');
    return Buffer.concat([h, payload]);
};
const mvhd = (scale, ticks) => { const m = Buffer.alloc(100); m.writeUInt32BE(scale, 12); m.writeUInt32BE(ticks, 16); return box('mvhd', m); };
const tkhd = (ticks, w = 0, h = 0) => {
    const t = Buffer.alloc(84); t[3] = 3; t.writeUInt32BE(ticks, 20); t.writeUInt32BE(w * 65536, 76); t.writeUInt32BE(h * 65536, 80);
    return box('tkhd', t);
};
const mdhd = (scale, ticks) => { const m = Buffer.alloc(24); m.writeUInt32BE(scale, 12); m.writeUInt32BE(ticks, 16); return box('mdhd', m); };
const hdlr = (kind) => { const h = Buffer.alloc(24); h.write(kind, 8, 'latin1'); return box('hdlr', h); };
const stts = (count, delta) => { const s = Buffer.alloc(16); s.writeUInt32BE(1, 4); s.writeUInt32BE(count, 8); s.writeUInt32BE(delta, 12); return box('stts', s); };
const stsz = (count) => { const s = Buffer.alloc(12); s.writeUInt32BE(1, 4); s.writeUInt32BE(count, 8); return box('stsz', s); }; // every sample 1 byte
// [length in movie ticks, media time (-1 = empty), speed]
function elst(...edits) {
    const e = Buffer.alloc(8 + edits.length * 12); e.writeUInt32BE(edits.length, 4);
    edits.forEach(([ticks, mediaTime, speed = 1], k) => {
        e.writeUInt32BE(ticks, 8 + k * 12); e.writeInt32BE(mediaTime, 12 + k * 12); e.writeUInt16BE(speed, 16 + k * 12);
    });
    return box('edts', box('elst', e));
}

// The Auto Short layout, scaled down: movie clock 1000, a 32 s 24 fps vertical video after a 1-frame lead-in, and a
// 34.2 s voice track. `videoEdits` replaces the video track's edit list.
const LEAD = 42; // ms, one frame at 24 fps
function autoShort({ videoEdits = [[LEAD, -1], [32000, 0]], fragmented = false } = {}) {
    const video = box('trak', tkhd(LEAD + 32000, 720, 1280), elst(...videoEdits),
        box('mdia', mdhd(12288, 393216), hdlr('vide'), box('minf', box('stbl', stts(768, 512), stsz(768)))));
    const audio = box('trak', tkhd(34200), elst([34200, 1024]),
        box('mdia', mdhd(44100, 1508220), hdlr('soun'), box('minf', box('stbl', stts(1473, 1024), stsz(1473)))));
    const moov = box('moov', mvhd(1000, 34200), video, audio, ...(fragmented ? [box('mvex', box('trex', Buffer.alloc(24)))] : []));
    const media = fragmented ? [box('moof', Buffer.alloc(16)), box('mdat', Buffer.alloc(64))] : [box('mdat', Buffer.alloc(64))];
    // moov after mdat, as compose writes it.
    return Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('free'), ...media, moov]);
}
const info = (file) => {
    const why = {};
    return mp4Info(async (s, e) => new Uint8Array(file.subarray(s, e + 1)), file.length, why).then((r) => r ?? why.reason);
};

test('an Auto Short stitch (one short empty lead-in, then the media) is read with its frame and length', async () => {
    const result = await info(autoShort());
    assert.equal(result.width, 720);
    assert.equal(result.height, 1280);
    assert.equal(result.audio, true);
    assert.ok(Math.abs(result.seconds - 34.2) < 0.01, `voice length is the upper bound: ${result.seconds}`);
});

test('the lead-in is counted in the length, never dropped', async () => {
    // A video-only file whose lead-in + media is the longest thing in it.
    const video = box('trak', tkhd(8000, 640, 360), elst([400, -1], [8000, 0]),
        box('mdia', mdhd(1000, 8000), hdlr('vide'), box('minf', box('stbl', stts(200, 40), stsz(200)))));
    const file = Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('moov', mvhd(1000, 8000), video)]);
    const result = await info(file);
    assert.equal(result.seconds, 8.4, 'lead-in 0.4 s + 8 s of media, above the 8 s the headers claim');
    assert.equal(result.videoSeconds, null, 'exact visual coverage stays unknown with a lead-in');
});

test('anything beyond one short lead-in is still refused', async () => {
    for (const [why, edits] of [
        ['a lead-in over 0.5 s', [[501, -1], [32000, 0]]],
        ['a 2 s delayed start', [[2000, -1], [32000, 0]]],
        ['two lead-ins', [[20, -1], [20, -1], [32000, 0]]],
        ['a lead-in after the media', [[32000, 0], [42, -1]]],
        ['a lead-in at another speed', [[42, -1, 2], [32000, 0]]],
        ['a zero-length lead-in', [[0, -1], [32000, 0]]],
        ['two media edits', [[16000, 0], [16000, 0]]],
        ['an empty edit only', [[32000, -1]]],
    ]) assert.equal(await info(autoShort({ videoEdits: edits })), 'unsupported_layout', why);
});

test('a fragmented file is still refused', async () => {
    assert.equal(await info(autoShort({ fragmented: true })), 'fragmented');
});

test('lip-sync pricing is unchanged: a lead-in video has unknown visual coverage and is refused before payment', async () => {
    const result = await info(autoShort());
    assert.equal(result.videoSeconds, null);
    const latent = capabilityFor('fal-ai/latentsync');
    assert.deepEqual(checkSource(latent, { video_url: { seconds: result.seconds, videoSeconds: result.videoSeconds }, audio_url: { seconds: 5 } }),
        { ok: false, error: 'lipsync_video_length_unknown' });
    // A plain single-edit file reads exactly as before.
    const plain = await info(autoShort({ videoEdits: [[32000, 0]] }));
    assert.ok(Math.abs(plain.seconds - 34.2) < 0.01);
    assert.equal(plain.width, 720);
});
