import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan } from '../app/veyrnox/_lib/editorAgentPlan.mjs';
import { commitHistory, createHistory, undoHistory } from '../app/veyrnox/_lib/editorHistory.mjs';
import { addSequenceClip, addSequenceMarker, addSequenceMedia, addSequenceText, addSequenceTrack, emptySequence, moveSequence, setSequenceRate, setSequenceSpeedCurve, updateSequenceTrack } from '../app/veyrnox/_lib/editorSequence.mjs';
import { validateSequence } from '../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { SPEED_PRESETS } from '../app/veyrnox/_lib/editorSpeed.mjs';
import { speedFilm, speedTry } from '../app/veyrnox/_lib/editorSpeedFilm.mjs';

const ok = timeline => { assert.equal(timeline.error, undefined); assert.equal(validateSequence(timeline), null); return timeline; };
const build = (timeline, ...steps) => steps.reduce((film, step) => ok(step(film)), timeline);
const media = (id, kind, frames, name = id) => film => film.media[id] ? film : addSequenceMedia(film, { id, kind, frames, name, width: kind === 'audio' ? 0 : 1280, height: kind === 'audio' ? 0 : 720, hasAudio: kind !== 'image' });
const add = (kind, id, options) => film => addSequenceClip(film, kind, id, options);
/** One clip after another on the first row, 90 frames each, as the website adds them: v1, v2 and v3. */
const THREE = build(emptySequence(), ...['one', 'two', 'three'].flatMap(id => [media(id, 'video', 90), add('video', id)]));
/** A sound under the film. The website puts it in whole, however long it is. */
const sound = (frames, options, name) => film => add('audio', 'sound', { start: 0, ...options })(ok(media('sound', 'audio', frames, name)(film)));
const caption = (text, start, len) => film => addSequenceText(film, { text, start, len, caption: true, wordsEstimated: false, words: text.split(' ').map((word, k, all) => ({ text: word, start: Math.floor(k * len / all.length), len: Math.floor(len / all.length) })) });
const title = (start, len) => film => addSequenceText(film, { text: 'Title', start, len });
const locked = id => film => updateSequenceTrack(film, id, { locked: true });
/** A picture on a second row, which the website draws in front. */
const inFront = (id, kind, frames, options) => film => { const rows = ok(addSequenceTrack(ok(media(id, kind, frames)(film)), 'video')); return add('video', id, { ...options, trackId: rows.tracks.at(-1).id })(rows); };
const places = film => Object.fromEntries([...film.video, ...film.audio, ...film.text].map(({ id, start, len }) => [id, [start, len]]));
const at = (film, rate, id = 'v2') => places(ok(speedFilm(film, setSequenceRate(film, 'video', id, rate), id)));

test('a faster clip leaves no black, and a slower one covers nothing', () => {
    assert.deepEqual(at(THREE, 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90] });
    assert.deepEqual(at(THREE, .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90] });
    const smooth = ok(speedFilm(THREE, setSequenceSpeedCurve(THREE, 'video', 'v2', SPEED_PRESETS.smooth), 'v2'));
    assert.deepEqual(places(smooth), { v1: [0, 90], v2: [90, 120], v3: [210, 90] });
});

test('music under the film plays on without a jump: cut to fit it stops with the film, put in whole it stays whole', () => {
    const fitted = build(THREE, sound(5400, { len: 270 }));
    assert.deepEqual(at(fitted, 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], a4: [0, 225] });
    assert.deepEqual(at(fitted, .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], a4: [0, 360] });
    for (const frames of [5400, 360]) {
        const whole = build(THREE, sound(frames));
        assert.deepEqual(at(whole, 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], a4: [0, frames] });
        assert.deepEqual(at(whole, .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], a4: [0, frames] });
    }
});

test('a voice recording is never cut or moved: a faster clip then changes alone, a slower one still makes room', () => {
    const spoken = build(THREE, sound(270, {}, 'Voiceover 12:30'));
    assert.deepEqual(at(spoken, 2), { v1: [0, 90], v2: [90, 45], v3: [180, 90], a4: [0, 270] });
    assert.deepEqual(at(spoken, .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], a4: [0, 270] });
});

test('a voice put in before its pictures keeps its captions, as long as it has captions to the end', () => {
    const film = build(THREE, sound(600), ...[10, 100, 190, 280, 370, 460, 550].map(start => caption('said by the voice', start, 45)));
    for (const rate of [2, .5]) assert.deepEqual(Object.entries(at(film, rate)).filter(([id]) => id[0] !== 'v'), Object.entries(places(film)).filter(([id]) => id[0] !== 'v'));
});

test('an imported voice-over that plays on after the film is not cut with the song that ends with it', () => {
    const film = build(THREE, media('story', 'audio', 400, 'story.m4a'), add('audio', 'story', { start: 0, len: 360 }), sound(360));
    for (const rate of [2, .5]) assert.equal(at(film, rate).a4[1], 360);
});

test('captions stay with the clip that says them, and titles with their picture', () => {
    const said = [caption('one two', 10, 60), caption('three four', 100, 60), caption('five six', 190, 60)];
    assert.deepEqual(at(build(THREE, ...said), 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], t4: [10, 60], t5: [95, 30], t6: [145, 60] });
    assert.deepEqual(at(build(THREE, ...said), .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], t4: [10, 60], t5: [110, 120], t6: [280, 60] });
    // A song that plays on after the film is no voice, even as loud as the clips and with captions over it.
    for (const frames of [5400, 360]) {
        const song = build(THREE, ...said, sound(frames));
        assert.deepEqual(at(song, 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], t4: [10, 60], t5: [95, 30], t6: [145, 60], a7: [0, frames] });
        assert.deepEqual(at(song, .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], t4: [10, 60], t5: [110, 120], t6: [280, 60], a7: [0, frames] });
    }
    assert.deepEqual(at(build(THREE, title(200, 40)), 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], t4: [155, 40] });
});

test('something later on a locked row cannot follow, so only the clip changes', () => {
    const film = build(THREE, title(190, 60), locked('text-0'));
    assert.deepEqual(at(film, 2), { v1: [0, 90], v2: [90, 45], v3: [180, 90], t4: [190, 60] });
    assert.deepEqual(at(film, .5), { v1: [0, 90], v2: [90, 180], v3: [180, 90], t4: [190, 60] });
    assert.equal(setSequenceRate(build(THREE, locked('video-0')), 'video', 'v2', 2).error, 'Unlock this track to edit it.');
});

test('a second video row: a later clip and the markers follow, a logo over the film lasts as long as the film', () => {
    const cutaway = build(THREE, inFront('extra', 'video', 60, { start: 190 }), film => addSequenceMarker(film, 200));
    const faster = ok(speedFilm(cutaway, setSequenceRate(cutaway, 'video', 'v2', 2), 'v2'));
    assert.deepEqual(places(faster), { v1: [0, 90], v2: [90, 45], v3: [135, 90], v5: [145, 60] });
    assert.deepEqual(faster.markers.map(({ frame }) => frame), [155]);
    const logo = build(THREE, inFront('logo', 'image', 1, { start: 0, len: 270 }));
    assert.deepEqual(at(logo, 2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], v5: [0, 225] });
    assert.deepEqual(at(logo, .5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], v5: [0, 360] });
});

test('a sound and a refused change pass through, and a project without markers gets none', () => {
    const film = build(THREE, sound(270)), slower = ok(setSequenceRate(film, 'audio', 'a4', .5)), refused = setSequenceRate(film, 'video', 'v9', 2);
    assert.equal(speedFilm(film, slower, 'a4'), slower);
    assert.equal(speedFilm(film, refused, 'v9'), refused);
    const { markers, ...bare } = film;
    assert.deepEqual(markers, []);
    assert.ok(!('markers' in ok(speedFilm(bare, setSequenceRate(bare, 'video', 'v2', .5), 'v2'))));
});

test('each further try starts from the film before the first one and is one step for Undo, until something else is edited', () => {
    const first = build(THREE, sound(5400, { len: 270 }), title(95, 80));
    const change = ({ tried, history }, rate) => { const next = speedTry(tried, history.now, 'v2', film => setSequenceRate(film, 'video', 'v2', rate)); return { tried: next, history: commitHistory(history, ok(next.last)) }; };
    const twice = [4, 2].reduce(change, { tried: null, history: createHistory(first) });
    assert.deepEqual(places(twice.history.now), at(first, 2));
    assert.equal(twice.history.past.length, 2);
    assert.deepEqual(places(undoHistory(twice.history).now), at(first, 4));
    assert.equal(change(twice, 1).history.now, first);
    const edited = ok(moveSequence(twice.history.now, 'text', 't5', 0, undefined, false));
    assert.deepEqual(places(change({ tried: twice.tried, history: commitHistory(twice.history, edited) }, 1).history.now).t5[0], 0);
});

test('a speed that the AI edit sets leaves no black and covers nothing either', () => {
    const plan = rate => places(checkPlan(build(THREE, sound(5400)), { commands: [{ op: 'setSpeed', kind: 'video', id: 'v2', rate }] }).next);
    assert.deepEqual(plan(2), { v1: [0, 90], v2: [90, 45], v3: [135, 90], a4: [0, 5400] });
    assert.deepEqual(plan(.5), { v1: [0, 90], v2: [90, 180], v3: [270, 90], a4: [0, 5400] });
});
