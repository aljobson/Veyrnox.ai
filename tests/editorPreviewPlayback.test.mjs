import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewer } from '../app/veyrnox/_lib/editorPreview.mjs';
import { emptySequence, addSequenceMedia, addSequenceClip } from '../app/veyrnox/_lib/editorSequence.mjs';

// A decoder whose one-off seeks are counted apart from its in-order iterator, as a long-GOP file makes them very unequal.
function fakeDecoder() {
    const log = { seeks: [], iterators: [], closed: 0, gate: null };
    const picture = time => ({ timestamp: time, canvas: { width: 16, height: 9, time } });
    class CanvasSink {
        async getCanvas(time) { log.seeks.push(time); await log.gate?.(time); return picture(time); }
        canvases(from) {
            log.iterators.push(from);
            let n = 0;
            return { next: async () => { const time = from + n++ / 30; await log.gate?.(time); return { done: time > 10, value: picture(time) }; },
                return: async () => { log.closed++; return { done: true }; } };
        }
    }
    class Input { async getPrimaryVideoTrack() { return { canBeTransparent: async () => false }; } dispose() {} }
    return { log, load: async () => ({ Input, BlobSource: class {}, ALL_FORMATS: [], CanvasSink }) };
}
function setup() {
    const timeline = addSequenceClip(addSequenceMedia(emptySequence(), { id: 'l-1', kind: 'video', frames: 300, width: 1280, height: 720, hasAudio: false }), 'video', 'l-1');
    const painted = [];
    const context = new Proxy({}, { get: (target, name) => name === 'drawImage' ? source => painted.push(source.time) : name in target ? target[name] : () => ({}), set: (target, name, value) => { target[name] = value; return true; } });
    const decoder = fakeDecoder();
    const preview = createPreviewer(new Map([['l-1', {}]]), new Map(), decoder.load);
    const draw = frame => preview.draw(timeline, frame, { width: 1280, height: 720, getContext: () => context });
    return { ...decoder, preview, draw, painted, timeline };
}
// Holds every decode until released, to stand in for a decoder slower than the screen refresh.
function hold(log) {
    const waiting = [];
    log.gate = () => new Promise(resolve => waiting.push(resolve));
    return async () => { log.gate = null; waiting.splice(0).forEach(resolve => resolve()); };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('playing forward decodes in order through one iterator instead of seeking for every frame', async () => {
    const f = setup();
    for (let frame = 0; frame < 30; frame++) assert.equal(await f.draw(frame), true);
    // Nothing seeks: the reader opened for the first frame is the one playback continues, so a clip is entered once.
    assert.equal(f.log.seeks.length, 0);
    assert.equal(f.log.iterators.length, 1);
    assert.ok(Math.abs(f.painted.at(-1) - 29 / 30) < 1e-6);
    f.preview.dispose();
});

test('a frame that finishes after a later one was asked for is still painted', async () => {
    const f = setup();
    await f.draw(0);
    const release = hold(f.log);
    const first = f.draw(1); await settle();
    const second = f.draw(2);
    await release();
    assert.equal(await first, true);
    assert.equal(await second, true);
    assert.equal(f.painted.length, 3);
    f.preview.dispose();
});

test('a seek backwards still replaces a frame that is being decoded', async () => {
    const f = setup();
    const release = hold(f.log);
    const late = f.draw(200); await settle();
    const wanted = f.draw(5);
    await release();
    assert.equal(await late, false);
    assert.equal(await wanted, true);
    assert.deepEqual(f.painted, [5 / 30]);
    f.preview.dispose();
});

test('a step backwards seeks directly; a jump forwards starts a new reader; each old one is closed', async () => {
    const f = setup();
    await f.draw(0); await f.draw(1);
    await f.draw(250);
    assert.deepEqual([f.log.iterators.length, f.log.closed, f.log.seeks.length], [2, 1, 0]);
    await f.draw(100);
    assert.deepEqual([f.log.iterators.length, f.log.closed, f.log.seeks.length], [2, 2, 1]);
    await f.draw(101); f.preview.dispose(); await settle();
    assert.deepEqual([f.log.iterators.length, f.log.closed], [3, 3]);
});

// A failed read may already have drawn over the pooled canvas the last answer points at.
test('after a decode error the previous frame is decoded again, not taken from the cache', async () => {
    const f = setup();
    await f.draw(0);
    f.log.gate = async () => { throw new Error('decode'); };
    await assert.rejects(f.draw(60));
    f.log.gate = null;
    const before = f.log.seeks.length + f.log.iterators.length;
    assert.equal(await f.draw(0), true);
    assert.equal(f.log.seeks.length + f.log.iterators.length, before + 1);
    f.preview.dispose();
});
