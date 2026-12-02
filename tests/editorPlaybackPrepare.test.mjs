import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness, readEditorSource } from './helpers/editorRoundHarness.mjs';

// Mixing a minute of sound takes seconds. Play used to start that work, show "Pause", and sit still until it ended.
function setup() {
    const log = { mixes: 0, signals: [], release: null, hold: false };
    globalThis.AudioContext = class { async resume() {} createBufferSource() { return { connect() {}, start() {}, stop() {}, disconnect() {} }; } get currentTime() { return 0; } get destination() { return {}; } async close() {} };
    const mix = { duration: 10, getChannelData: () => new Float32Array(4) };
    const { createAudioPlayer } = hookHarness().load('app/veyrnox/_lib/editorPlayback.mjs', {
        './editorTimeline.mjs': { FPS: 30, totalFrames: () => 300 },
        './editorAudio.mjs': { SAMPLE_RATE: 48000, mixAudio: async (_tl, _inputs, _length, signal) => {
            log.mixes++; log.signals.push(signal);
            if (log.hold) await new Promise(resolve => { log.release = resolve; });
            if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
            return mix;
        } },
        mediabunny: { Input: class { dispose() {} }, BlobSource: class {}, ALL_FORMATS: [] },
    });
    const tl = () => ({ video: [{ mediaId: 'a' }], audio: [], media: { a: { kind: 'video' } } });
    return { log, player: createAudioPlayer(), tl, blobs: new Map([['a', {}]]) };
}

test('sound prepared before Play is not mixed again when Play starts', async () => {
    const f = setup(), tl = f.tl();
    await f.player.prepare(tl, f.blobs);
    assert.equal(await f.player.start(tl, f.blobs, 0), true);
    assert.equal(f.log.mixes, 1);
});
test('Play while the sound is still being prepared joins that work', async () => {
    const f = setup(), tl = f.tl();
    f.log.hold = true;
    const prepared = f.player.prepare(tl, f.blobs);
    await new Promise(resolve => setImmediate(resolve));
    const started = f.player.start(tl, f.blobs, 0);
    await new Promise(resolve => setImmediate(resolve));
    f.log.hold = false; f.log.release(); await prepared;
    assert.equal(await started, true);
    assert.equal(f.log.mixes, 1);
});
test('an edit makes the prepared sound stale, and cancelling stops the work', async () => {
    const f = setup();
    await f.player.prepare(f.tl(), f.blobs);
    await f.player.start(f.tl(), f.blobs, 0);
    assert.equal(f.log.mixes, 2, 'a new timeline is mixed again');
    f.log.hold = true;
    const pending = f.player.prepare(f.tl(), f.blobs);
    await new Promise(resolve => setImmediate(resolve));
    f.player.cancelPrepare();
    assert.equal(f.log.signals.at(-1).aborted, true);
    f.log.hold = false; f.log.release(); await pending;
});
test('the workspace prepares sound after edits and says so while Play waits', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    assert.match(source, /player\.current\.prepare\(tl, blobs\.current\)/);
    assert.match(source, /player\.current\?\.cancelPrepare\(\)/);
    assert.match(readEditorSource('app/veyrnox/_components/editor/EditorTransport.js'), /preparing&&<span role="status"[^>]*>\{t\("app\.editor\.transport\.preparing"\)\}/);
});

// Copilot review: pressing Play before the background timer fires, then the timer firing, mixed twice.
test('the sound is not mixed twice when the background work starts while Play is already mixing', async () => {
    const f = setup(), tl = f.tl();
    f.log.hold = true;
    const started = f.player.start(tl, f.blobs, 0);
    await new Promise(resolve => setImmediate(resolve));
    const prepared = f.player.prepare(tl, f.blobs);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.log.mixes, 1);
    f.log.hold = false; f.log.release();
    assert.equal(await started, true);
    await prepared;
    assert.equal(f.log.mixes, 1);
});
test('cancelling background work does not cancel the mix Play is waiting for', async () => {
    const f = setup(), tl = f.tl();
    f.log.hold = true;
    const started = f.player.start(tl, f.blobs, 0);
    await new Promise(resolve => setImmediate(resolve));
    f.player.cancelPrepare();
    assert.equal(f.log.signals[0].aborted, false);
    f.log.hold = false; f.log.release();
    assert.equal(await started, true);
});
test('the workspace waits while Play is preparing, and cancels background work only when the edit changes', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    assert.match(source, /if \(playing \|\| preparing \|\| !total/);
    assert.match(source, /\[tl, total, loaded, tick, playing, preparing\]/);
    assert.match(source, /useEffect\(\(\) => \(\) => player\.current\?\.cancelPrepare\(\), \[tl, loaded, tick\]\)/);
});
