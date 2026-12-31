import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translateEditorRender } from '../lib/editorServerRenderTranslate.js';
import { extractSequenceAudio } from '../app/veyrnox/_lib/editorSequence.mjs';
const fixture = version => JSON.parse(readFileSync(new URL(`./fixtures/editorServerRender/${version}.json`, import.meta.url)));
for (const version of ['v2', 'v3']) test(`${version}: pure ordered translation, trim, placement, dissolve, audio, volume and text`, () => {
    const tl = fixture(version), before = structuredClone(tl);
    const result = translateEditorRender(tl), commands = result.calls.filter(c => c.method === 'edit.apply').map(c => c.params.command);
    assert.deepEqual(tl, before);
    assert.equal(result.calls[0].method, 'project.create');
    assert.deepEqual(result.calls[0].params.video, { width: 1920, height: 1080, rateNum: 30, rateDen: 1 });
    assert.equal(result.calls.at(-1).method, 'export.run');
    // Each tail collapses to Concat's floor, then grows by the clip length less that floor (lengths 2, 3, 3 s).
    assert.deepEqual(commands.filter(c => c.op === 'trimClip').map(c => [c.edge, Number(c.delta.toFixed(6))]),
        [['start', 1], ['end', -86400], ['end', 1.983333], ['end', -86400], ['end', 2.983333], ['start', 2], ['end', -86400], ['end', 2.983333]]);
    assert.deepEqual(commands.filter(c => c.op === 'moveClips').map(c => c.moves[0].start), version === 'v2' ? [0, 2, 1] : [1, 3, 1]);
    assert.deepEqual(commands.filter(c => c.op === 'updateClip').map(c => c.patch), [{ volume: .5 }, { transitionIn: { id: 'concat.dissolve', duration: .5 } }, { volume: .25 }]);
    assert.equal(commands.at(-1).op, 'addTextClip');
    assert.equal(commands.at(-1).start, .5);
    assert.equal(commands.at(-1).duration, 2);
    assert.ok(Math.abs(commands.at(-1).offsetY - .3) < 1e-9);
});
test('unsupported transition and text edits are explicit, with no partial calls', () => {
    for (const [mutate, feature] of [[t => { t.video[0].transitionType = 'unknown'; }, 'transitionType'], [t => { t.text[0].x = .2; }, 'text.x'], [t => { t.text[0].style = {}; }, 'text.style'], [t => { t.video[0].reverse = true; }, 'reverse']]) {
        const tl = fixture('v3'); mutate(tl);
        assert.deepEqual(translateEditorRender(tl), { error: 'editor_render_unsupported', feature });
    }
});
test('resolution caps are enforced before a call plan is returned', () => {
    const tl = fixture('v3'); tl.video = [tl.video[0]]; tl.video[0].in = 0; tl.video[0].start = 0; tl.video[0].len = 3601;
    tl.media[tl.video[0].mediaId].frames = 18000;
    assert.equal(translateEditorRender(tl).error, 'editor_render_duration_limit');
    assert.equal(translateEditorRender(tl, { resolution: '720p' }).width, 1280);
    tl.video[0].len = 9001;
    assert.equal(translateEditorRender(tl, { resolution: '720p' }).error, 'editor_render_duration_limit');
});
test('4K 60 fps changes the render project while timeline timing stays source-time based', () => {
    const tl = fixture('v3');
    const result = translateEditorRender(tl, { resolution: '2160p', frameRate: 60 });
    assert.equal(result.error, undefined);
    assert.deepEqual([result.width, result.height, result.frameRate, result.maxOutputBytes], [3840, 2160, 60, 50 * 1024 * 1024]);
    assert.deepEqual(result.calls[0].params.video, { width: 3840, height: 2160, rateNum: 60, rateDen: 1 });
    assert.equal(result.calls.at(-1).params.width, 3840);
    assert.equal(result.calls.at(-1).params.height, 2160);
    assert.equal(translateEditorRender(tl, { resolution: '2160p', frameRate: 50 }).feature, 'canvas.frame_rate');
});
test('4:5, canonical custom, and source canvases keep their ratio independently of resolution', () => {
    const tl = fixture('v3');
    tl.aspect = '4:5';
    assert.deepEqual([translateEditorRender(tl).width, translateEditorRender(tl).height], [1080, 1350]);
    tl.aspect = 'custom:5x8';
    assert.deepEqual([translateEditorRender(tl).width, translateEditorRender(tl).height], [1080, 1728]);
    tl.aspect = 'source';
    const first = tl.media[tl.video[0].mediaId]; first.width = 1000; first.height = 2000;
    assert.deepEqual([translateEditorRender(tl).width, translateEditorRender(tl).height], [1080, 2160]);
    tl.aspect = 'custom:10x16';
    assert.equal(translateEditorRender(tl).error, 'editor_render_invalid_document');
});
test('extreme custom canvases preserve their ratio inside the server render dimension cap', () => {
    const tl = fixture('v3');
    tl.aspect = 'custom:1x4';
    const result = translateEditorRender(tl, { resolution: '2160p' });
    assert.deepEqual([result.width, result.height], [1024, 4096]);
    assert.deepEqual(result.calls[0].params.video, { width: 1024, height: 4096, rateNum: 30, rateDen: 1 });
    assert.deepEqual([result.calls.at(-1).params.width, result.calls.at(-1).params.height], [1024, 4096]);
});
test('invalid schemas and unimplemented visual features cannot disappear silently', () => {
    const tl = fixture('v3'); tl.video[0].filter = { brightness: 2 };
    assert.equal(translateEditorRender(tl).feature, 'filter');
    assert.equal(translateEditorRender({ schemaVersion: 1 }).feature, 'schemaVersion');
});
const row = (id, kind) => ({ id, kind, name: id, locked: false, muted: false, hidden: false });
const placed = (result, kind) => { const commands = result.calls.filter(c => c.method === 'edit.apply').map(c => c.params.command);
    const added = result.calls.filter(c => c.params.command?.op === 'addClip' && c.params.command.trackId.$ref === `track:${kind}`).map(c => c.capture);
    return added.map(id => [id, commands.find(c => c.op === 'moveClips' && c.moves[0].clipId.$ref === id).moves[0].start, commands.find(c => c.op === 'updateClip' && c.clipId.$ref === id && 'volume' in c.patch)?.patch.volume ?? 1]); };
test('extra rows export when nothing on them plays at the same time', () => {
    const plain = fixture('v3'), empty = fixture('v3');
    empty.tracks.push(row('video-5', 'video'), row('audio-5', 'audio'), row('text-5', 'text'));
    assert.deepEqual(translateEditorRender(empty), translateEditorRender(plain));
    const spread = fixture('v3'); spread.tracks.push(row('video-5', 'video'), row('audio-5', 'audio'));
    spread.video[1].trackId = 'video-5'; spread.video[1].transition = 0;
    spread.audio.push({ ...spread.audio[0], id: 'a9', start: 0, in: 0, len: 30, trackId: 'audio-5' });
    const result = translateEditorRender(spread);
    assert.equal(result.error, undefined);
    assert.deepEqual(placed(result, 'video').map(c => c.slice(0, 2)), [['clip:v1', 1], ['clip:v2', 3]]);
    assert.deepEqual(placed(result, 'audio').map(c => c.slice(0, 2)), [['clip:a9', 0], ['clip:a3', 1]]);
});
test('a sound moved off its picture still exports under music: it plays from the picture again, once', () => {
    const tl = fixture('v3'), before = structuredClone(tl); tl.tracks.push(row('audio-5', 'audio'));
    tl.video[1].transition = 0; tl.video[0].volume = 0;
    const { id, mediaId, start, in: from, len } = tl.video[0];
    tl.audio.push({ id: 'a9', mediaId, start, in: from, len, volume: .7, trackId: 'audio-5' });
    const sent = structuredClone(tl), result = translateEditorRender(tl);
    assert.equal(result.error, undefined);
    assert.deepEqual(tl, sent);
    assert.deepEqual(placed(result, 'video')[0], [`clip:${id}`, 1, .7]);
    assert.deepEqual(placed(result, 'audio'), [['clip:a3', 1, before.audio[0].volume]]);
});
test('a sound separated in the Editor exports under music, and settings that change nothing are not refused', () => {
    const tl = fixture('v3'); tl.tracks.push(row('audio-5', 'audio')); tl.video[1].transition = 0; tl.video[0].volume = .7;
    const separated = extractSequenceAudio(tl, tl.video[0].id, 'audio-5'); assert.equal(separated.error, undefined);
    assert.deepEqual([separated.audio.at(-1).rate, separated.audio.at(-1).fadeIn, separated.audio.at(-1).fadeOut], [1, 0, 0]);
    const result = translateEditorRender(separated);
    assert.equal(result.error, undefined); assert.deepEqual(result, translateEditorRender(tl));
    for (const [key, value] of [['rate', 1.5], ['fadeIn', 5], ['fadeOut', 5]]) {
        const changed = structuredClone(separated); changed.audio.at(-1)[key] = value;
        assert.deepEqual(translateEditorRender(changed), { error: 'editor_render_unsupported', feature: key });
        const picture = fixture('v3'); picture.video[0][key] = value;
        assert.deepEqual(translateEditorRender(picture), { error: 'editor_render_unsupported', feature: key });
    }
});
test('rows that do play at the same time are refused by name, never flattened', () => {
    const layered = fixture('v3'); layered.tracks.push(row('video-5', 'video')); layered.video[1].trackId = 'video-5'; layered.video[1].transition = 0; layered.video[1].start = 60;
    assert.deepEqual(translateEditorRender(layered), { error: 'editor_render_unsupported', feature: 'multiple_tracks' });
    // The sound was moved in time, or sits under a dissolve: playing it from the picture would sound different.
    for (const change of [sound => { sound.start += 5; }, sound => { sound.len -= 5; }, (_, tl) => { tl.video[1].transition = 15; }]) {
        const tl = fixture('v3'); tl.tracks.push(row('audio-5', 'audio')); tl.video[1].transition = 0; tl.video[0].volume = 0;
        const { mediaId, start, in: from, len } = tl.video[0], sound = { id: 'a9', mediaId, start, in: from, len, volume: 1, trackId: 'audio-5' };
        tl.audio.push(sound); change(sound, tl);
        assert.deepEqual(translateEditorRender(tl), { error: 'editor_render_unsupported', feature: 'multiple_tracks' });
    }
    const stacked = fixture('v3'); stacked.audio.push({ ...stacked.audio[0], id: 'a9' });
    assert.deepEqual(translateEditorRender(stacked), { error: 'editor_render_unsupported', feature: 'overlapping_clips' });
});
