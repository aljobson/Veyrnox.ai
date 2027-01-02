import { parameterKeyframe } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { SPEED_PRESETS } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
import { speedCurve, type SpeedPoint } from '../src/lib/editorSpeedEdit';
import type { Clip, TextClip } from '../src/lib/nativeEditorModel';
import { LOUD, SILENT, clip, locked, mask, own, photo, places, row2, said, silently, take, taken, typed, voice, words, type Film, type Known, type Place } from './fixtures/editorFilms';
import { JOINED, THREE, change, faster, onlyTheClip, project, rate, slower, twiceAndHalf, type Edit } from './fixtures/editorSpeedFilms';

const curve = (points: readonly SpeedPoint[]): Edit => (timeline, chosen) => speedCurve(timeline, chosen, points);

describe('captions and titles', () => {
    const two = words('t1', [100, 30], { caption: true, text: 'two words', words: [{ text: 'two', start: 0, len: 12 }, { text: 'words', start: 14, len: 16 }], wordsEstimated: false });
    test('of what the clip itself says keep to it, word by word', () => {
        const film = project({ text: [two, said('t2', [200, 30])] }), heard = (times: number) => change(film, rate(times), 'v2', LOUD).text.map(({ start, len, words: timed }) => [start, len, ...timed!.flatMap(word => [word.start, word.len])]);
        expect(heard(2)).toEqual([[95, 15, 0, 6, 7, 8], [155, 30, 0, 30]]);
        expect(heard(.5)).toEqual([[110, 60, 0, 24, 28, 32], [290, 30, 0, 30]]);
    });
    test('of a clip that plays backwards do so too', () => {
        const film = project({ video: [THREE[0], { ...THREE[1], in: 89, reverse: true }, THREE[2]], text: [said('t1', [100, 30])] });
        expect([2, .5].map(times => places(change(film, rate(times), 'v2', LOUD)).t1)).toEqual([[95, 15], [111, 60]]);
    });
    test('of what a recording or another voice says keep to that. One that runs on after it is not said by it', () => {
        const film = { audio: [voice('a1', [95, 80]), voice('a2', [185, 80])], text: [two, said('t2', [190, 30])] };
        expect(twiceAndHalf(film, SILENT)).toEqual([{ ...JOINED[0], v3: [175, 90], a1: [95, 80], a2: [180, 80], t1: [100, 30], t2: [185, 30] }, { ...JOINED[1], a1: [95, 80], a2: [275, 80], t1: [100, 30], t2: [280, 30] }]);
        expect(slower({ audio: [take('a1', [95, 80])], text: [said('t1', [100, 30])] })).toEqual({ ...JOINED[1], a1: [95, 80], t1: [100, 30] });
        expect(slower({ audio: [voice('a1', [95, 40])], text: [said('t1', [120, 40])] })).toEqual({ ...JOINED[1], a1: [95, 40], t1: [150, 80] });
    });
    const five = Array.from({ length: 5 }, (_, k) => clip(`v${k + 1}`, [k * 90, 90])), onEach = (make: typeof typed) => five.map((_, k) => make(`t${k + 1}`, [k * 90 + 5, 80]));
    test('on silent or talking clips go with their clips under a song that plays most of its file, and the song plays on', () => {
        const song = (volume = 1) => [clip('a1', [0, 450], { mediaId: 'take840', volume })], sound = (level: number[]): Known => ({ waveforms: Object.fromEntries(five.map(({ id }) => [id, level])) });
        const estimated = onEach(said).map(caption => ({ ...caption, wordsEstimated: true }));
        for (const [known, text] of [[sound([]), onEach(typed)], [sound([]), estimated], [sound([1]), onEach(typed)], [sound([1]), onEach(said)]] as const)
            expect(slower({ video: five, audio: song(), text }, known)).toMatchObject({ v3: [270, 90], a1: [0, 540], t1: [5, 80], t2: [100, 160], t3: [275, 80], t4: [365, 80], t5: [455, 80] });
    });
    test('stay with a sound like that once it says something that no clip can say, also when their words were typed again', () => {
        const spoken = [...onEach(said).slice(0, 4), said('t5', [330, 60])], voiceOver = (text: TextClip[]) => slower({ video: five, audio: [clip('a1', [0, 450], { mediaId: 'take840' })], text });
        for (const text of [spoken, spoken.map(caption => ({ ...caption, words: [] }))])
            expect(voiceOver(text)).toMatchObject({ v3: [270, 90], a1: [0, 540], t1: [5, 80], t2: [95, 80], t3: [185, 80], t4: [275, 80], t5: [330, 60] });
    });
    describe('of talking clips go with them under a song that is just as loud', () => {
        const four = [0, 1, 2, 3].map(k => clip(`v${k + 1}`, [k * 90, 90])), SAID = [[0, 20], [22, 20], [44, 36]] as const;
        const says = (id: string, [start, len]: Place, ...from: number[]) => words(id, [start, len], { caption: true, wordsEstimated: false, text: from.map(() => 'one two three').join(' '),
            words: from.flatMap(at => SAID.map(([first, length], k) => ({ text: ['one', 'two', 'three'][k], start: at - start + first, len: length }))) });
        const each = [5, 95, 185, 275].map((start, k) => says(`t${k + 1}`, [start, 80], start)), put = (...changed: TextClip[]) => each.map(text => changed.find(({ id }) => id === text.id) ?? text);
        const JOINED_UP = { v1: [0, 180], v2: [180, 90], v3: [270, 90], v4: [360, 90], t1: [10, 160], t2: [185, 80], t3: [275, 80], t4: [365, 80] };
        const after = (text: TextClip[], mediaId: string, volume = 1) => slower({ video: four.map(one => ({ ...one, volume })), audio: [clip('a1', [0, 360], { mediaId })], text }, LOUD, 'v1');
        const STAYS = { v2: [180, 90], t2: [95, 80], t3: [185, 80], t4: [275, 80] }, SHORT = 'take600', LONG = 'take840';
        test.each([['less', LONG], ['more', SHORT]])('or a little louder, and plays %s than half of its file, also when one runs on past its clip', (_, mediaId) => {
            expect(after(put(says('t3', [185, 86], 185)), mediaId)).toMatchObject({ ...JOINED_UP, t3: [275, 86] });
            expect(after(put(says('t2', [95, 92], 95)), mediaId)).toMatchObject({ ...JOINED_UP, t2: [185, 92] });
            expect(after(put(says('t2', [102, 80], 102)), mediaId)).toMatchObject({ ...JOINED_UP, t2: [192, 80] });
            expect(after(each, mediaId, .8)).toMatchObject(JOINED_UP);
        });
        const joined = [says('t2', [5, 170], 5, 95), each[2], each[3]];
        test('also when two of them were joined, or a clip was trimmed under one, where the song plays less than half of its file', () => {
            expect(after(joined, LONG)).toMatchObject({ v4: [360, 90], t2: [10, 255], t3: [275, 80], t4: [365, 80] });
            expect(after(put(says('t4', [255, 80], 255)), LONG)).toMatchObject({ ...JOINED_UP, t4: [345, 80] });
        });
        test('but stay with a voice that was cut to fit the film, with or without a word that runs across a cut', () => {
            for (const mediaId of ['take400', SHORT]) {
                expect(after(joined, mediaId)).toMatchObject({ v2: [180, 90], t2: [5, 170], t3: [185, 80], t4: [275, 80] });
                expect(after(put(says('t4', [255, 80], 255)), mediaId)).toMatchObject({ ...STAYS, t4: [255, 80] });
            }
        });
        test('and with a song that plays less than half of its file, once captions run across at least half of the cuts, as lyrics do', () => {
            const lyrics = [says('t1', [5, 80], 5), says('t2', [60, 80], 60), says('t3', [150, 80], 150), says('t4', [275, 80], 275)];
            expect(after(lyrics, LONG)).toMatchObject({ ...STAYS, t2: [60, 80], t3: [150, 80] });
            expect(after(lyrics.map(text => text.id === 't3' ? { ...text, start: 185 } : text), LONG)).toMatchObject({ v4: [360, 90], t3: [275, 80], t4: [365, 80] });
            const some = (count: number, text: TextClip[], volume = 1, more: Clip[] = []) => slower({ video: [...four.slice(0, count).map(one => ({ ...one, volume })), ...more], audio: [clip('a1', [0, count * 90], { mediaId: LONG })], text }, LOUD, 'v1');
            const cutaways = [clip('v5', [10, 20], row2), clip('v6', [35, 20], row2), clip('v7', [150, 20], row2)];
            for (const film of [some(2, [lyrics[1]]), some(3, [lyrics[1]]), some(2, [lyrics[1]], 1, cutaways)]) expect(film).toMatchObject({ v2: [180, 90], t2: [60, 80] });
            expect(some(1, [each[0]], .8)).toMatchObject({ t1: [10, 160] });
            expect(some(2, [each[0], each[1]], .8)).toMatchObject({ t1: [10, 160], t2: [185, 80] });
            expect(some(3, [typed('t1', [60, 80]), typed('t2', [150, 80]), says('t3', [185, 80], 185)], .8)).toMatchObject({ t3: [275, 80] });
        });
        test('and with any sound over clips that are silent, or were turned down to half of it', () => {
            for (const mediaId of [SHORT, LONG]) for (const volume of [.5, .3]) expect(after(each, mediaId, volume)).toMatchObject(STAYS);
            expect(slower({ video: four.map((one, k) => ({ ...one, volume: k ? .3 : 1 })), audio: [clip('a1', [0, 360], { mediaId: LONG })], text: each.slice(1) }, LOUD, 'v1')).toMatchObject(STAYS);
            expect(slower({ video: four, audio: [clip('a1', [0, 360], { mediaId: LONG })], text: each }, { waveforms: Object.fromEntries(four.map(({ id }) => [id, []])) }, 'v1')).toMatchObject(STAYS);
        });
    });
    test('of a voice stay with it, also where a shorter song plays, and those of a recording where any other shorter sound does', () => {
        const song = clip('a2', [180, 90], { mediaId: 'take120', volume: .3, trackId: 'audio-1' }), sound = take('a2', [180, 90], { trackId: 'audio-1' });
        for (const audio of [[voice('a1', [0, 260]), song], [take('a1', [0, 260]), song], [voice('a1', [0, 260]), sound]])
            expect(slower({ audio, text: [said('t1', [200, 40])], tracks: { 'audio-1': {} } }, SILENT, 'v1')).toEqual({ v1: [0, 180], v2: [180, 90], v3: [270, 90], a1: [0, 260], a2: [270, 90], t1: [200, 40] });
    });
    test('of a clip in front that talks go with that one, not with the silent one behind it', () => {
        const film = { video: [...silently([clip('v1', [0, 400])]), clip('v2', [90, 90], row2)], text: [said('t1', [100, 30])] };
        expect(twiceAndHalf(film).map(({ t1 }) => t1)).toEqual([[95, 15], [110, 60]]);
        expect(twiceAndHalf(film, {}, 'v1').map(({ t1 }) => t1)).toEqual([[100, 30], [100, 30]]);
    });
    test('go with the clip behind a cutaway, in a silent film too, also where the cutaway hides a cut', () => {
        const silent = { video: silently([clip('v1', [0, 400]), clip('v2', [30, 60], row2)]), text: [typed('t1', [0, 40]), typed('t2', [45, 40])] };
        expect(twiceAndHalf(silent)).toEqual(onlyTheClip(silent));
        expect(slower(silent, {}, 'v1')).toMatchObject({ v2: [30, 60], t1: [0, 80], t2: [90, 80] });
        const byTurns = { video: [clip('v1', [0, 130]), clip('v2', [90, 90], row2), THREE[2]], text: [typed('t1', [60, 60])] };
        for (const known of [SILENT, { waveforms: { v1: [], v2: [] } }]) expect(slower(byTurns, known)).toEqual({ v1: [0, 130], v2: [90, 180], v3: [270, 90], t1: [60, 60] });
        expect(slower({ video: [...THREE, clip('v4', [140, 80], row2)], text: [said('t1', [150, 25])] })).toEqual({ ...JOINED[1], v4: [230, 80], t1: [210, 50] });
        expect(slower({ video: [...THREE, clip('v4', [95, 90], row2)], text: [said('t1', [100, 30])] })).toEqual({ ...JOINED[1], v4: [185, 90], t1: [110, 60] });
    });
    test('that run across a cut stay on the same pictures', () => {
        expect(twiceAndHalf({ text: [words('t1', [150, 60]), words('t2', [0, 270]), words('t3', [60, 60])] })).toEqual([{ ...JOINED[0], t1: [120, 45], t2: [0, 225], t3: [60, 45] }, { ...JOINED[1], t1: [210, 90], t2: [0, 360], t3: [60, 90] }]);
        expect(twiceAndHalf({ text: [words('t1', [60, 60])] }, {}, 'v3').map(({ t1 }) => t1)).toEqual([[60, 60], [60, 60]]);
        expect(slower({ text: [words('t1', [80, 20])] }, {}, 'v1')).toMatchObject({ v2: [180, 90], t1: [160, 30] });
        expect(twiceAndHalf({ video: [clip('v1', [0, 100]), { ...THREE[1], ...row2 }, THREE[2]], text: [words('t1', [60, 80])] }).map(({ t1 }) => t1)).toEqual([[60, 55], [60, 130]]);
        const turns = { video: [clip('v1', [0, 105]), clip('v2', [90, 130], row2), clip('v3', [180, 90]), clip('v4', [270, 90])], text: [words('t1', [185, 120])] };
        expect(slower(turns)).toEqual({ v1: [0, 105], v2: [90, 260], v3: [310, 90], v4: [400, 90], t1: [315, 120] });
    });
    describe('on one row', () => {
        const labelled = (...text: TextClip[]) => ({ video: [clip('v1', [0, 400]), clip('v2', [120, 60], row2)], text: [...text, words('t9', [120, 60])] });
        test('keep their length and end before the next ones where they have no room to grow. A caption goes with what is said', () => {
            expect([words('t1', [10, 40]), words('t1', [10, 60]), words('t1', [50, 60]), typed('t1', [50, 60])].map(name => slower(labelled(name), {}, 'v1').t1)).toEqual([[20, 80], [20, 60], [60, 60], [100, 120]]);
            expect(slower(labelled(words('t1', [50, 60]), words('t2', [10, 40])), {}, 'v1')).toMatchObject({ t1: [60, 60], t2: [20, 40], t9: [120, 60] });
        });
        test('begin after the ones before them when the clip gets shorter', () => {
            expect(places(change(project(labelled(words('t1', [235, 40]), words('t2', [190, 40]))), rate(1.25), 'v1'))).toMatchObject({ t1: [212, 32], t2: [180, 32], t9: [120, 60] });
        });
        test('that lead up to the next clip do not come before the picture that they began with', () => {
            expect(twiceAndHalf({ text: [words('t1', [120, 48]), words('t2', [170, 60])] })).toEqual([{ ...JOINED[0], t1: [105, 24], t2: [130, 60] }, { ...JOINED[1], t1: [150, 96], t2: [260, 60] }]);
            expect(faster({ video: THREE.slice(0, 2), text: [words('t1', [120, 48]), words('t2', [170, 60])] })).toEqual({ v1: [0, 90], v2: [90, 45], t1: [105, 24], t2: [130, 60] });
        });
        test('on a clip that stays do so too while a speed curve slows down what is behind it', () => {
            expect(places(change(project({ video: [...THREE, clip('v4', [100, 30], row2)], text: [words('t1', [100, 20])] }), curve(SPEED_PRESETS.accelerate)))).toEqual({ v1: [0, 90], v2: [90, 72], v3: [162, 90], v4: [100, 30], t1: [100, 20] });
        });
        test('keep their length too where a curve slows them down in a clip that gets shorter', () => {
            const slowAtFirst = curve([{ position: 0, rate: .5 }, { position: .7, rate: .5 }, { position: .71, rate: 3 }, { position: 1, rate: 3 }]);
            const film = { video: [clip('v1', [0, 400]), clip('v2', [150, 30], row2), clip('v3', [400, 60])], text: [words('t1', [40, 45]), words('t2', [150, 30])] };
            expect(places(change(project(film), slowAtFirst, 'v1'))).toEqual({ v1: [0, 323], v2: [150, 30], v3: [323, 60], t1: [80, 45], t2: [150, 30] });
        });
        test('give way also when they run across a cut. They may come to lie over a caption, and over words on another row', () => {
            const film = { video: [clip('v1', [0, 90]), clip('v2', [90, 310]), clip('v3', [400, 60]), clip('v4', [120, 60], row2)], text: [words('t1', [75, 40]), words('t2', [120, 60])] };
            expect(slower(film)).toEqual({ v1: [0, 90], v2: [90, 620], v3: [710, 60], v4: [120, 60], t1: [75, 40], t2: [120, 60] });
            const captioned = { video: [clip('v1', [0, 400])], audio: [voice('a1', [0, 400])], text: [words('t1', [10, 60]), said('t2', [120, 60])] };
            expect(slower(captioned, {}, 'v1')).toMatchObject({ t1: [20, 120], t2: [120, 60] });
            const rows = { video: [clip('v1', [0, 400]), clip('v2', [120, 60], row2)], text: [words('t1', [50, 60]), words('t2', [120, 60], { trackId: 'text-1' })], tracks: { 'text-1': {} } };
            expect(slower(rows, {}, 'v1')).toMatchObject({ v1: [0, 800], t1: [100, 120], t2: [120, 60] });
        });
        test('leave the film alone when there is no room for all of them', () => {
            const film = { video: [clip('v1', [0, 400]), clip('v2', [50, 100], row2), clip('v3', [400, 100])], text: [words('t1', [50, 100]), words('t2', [160, 60]), words('t3', [230, 80]), words('t4', [400, 40])] };
            expect(faster(film, {}, 'v1')).toEqual(onlyTheClip(film, 'v1')[0]);
            expect(faster({ ...film, text: film.text.slice(0, 3) }, {}, 'v1')).toEqual({ v1: [0, 200], v2: [50, 100], v3: [200, 100], t1: [50, 100], t2: [150, 30], t3: [180, 40] });
        });
        test('may meet for less than half a second', () => {
            expect(faster({ video: [clip('v1', [0, 40]), clip('v2', [40, 40]), clip('v3', [80, 90])], text: [words('t1', [15, 35]), words('t2', [80, 40])] }, {}, 'v2')).toMatchObject({ v3: [60, 90], t1: [15, 35], t2: [60, 40] });
            expect(places(change(project({ video: [clip('v1', [0, 40]), clip('v2', [40, 40]), clip('v3', [80, 90])], text: [words('t1', [15, 35]), words('t2', [80, 40])] }), rate(8)))).toMatchObject({ v3: [45, 90], t1: [15, 35], t2: [45, 40] });
        });
        test('may lie over each other for longer when they already did', () => {
            expect(slower({ text: [words('t1', [95, 40]), words('t2', [125, 40])] })).toEqual({ ...JOINED[1], t1: [100, 80], t2: [160, 80] });
        });
    });
    test('and a picture in front do not get longer to fill a gap that stays behind a faster clip', () => {
        const across = (len: number) => ({ video: [...THREE, clip('v4', [150, 60], { ...row2, ...photo })], audio: [voice('a1', [100, len])], text: [words('t1', [150, 60])] });
        expect(faster(across(80))).toEqual(onlyTheClip(across(80))[0]);
        expect(faster(across(60))).toEqual({ v1: [0, 90], v2: [90, 45], v3: [160, 90], v4: [150, 40], a1: [100, 60], t1: [150, 40] });
        expect(faster(across(50))).toEqual({ v1: [0, 90], v2: [90, 45], v3: [150, 90], v4: [120, 60], a1: [100, 50], t1: [120, 60] });
        expect(faster(across(40))).toEqual({ ...JOINED[0], v4: [120, 45], a1: [100, 40], t1: [120, 45] });
    });
    test('go with the clip also where a voice keeps the whole gap behind it open', () => {
        const kept = { v1: [0, 90], v2: [90, 45], v3: [180, 90], a1: [100, 80] }, open = (...text: TextClip[]) => faster({ audio: [voice('a1', [100, 80])], text });
        expect(open(words('t1', [100, 30]), words('t2', [150, 30]))).toEqual({ ...kept, t1: [95, 15], t2: [120, 15] });
        expect(open(words('t1', [60, 120]))).toEqual({ ...kept, t1: [60, 75] });
        expect(open(words('t1', [155, 30]))).toEqual({ ...kept, t1: [123, 17] });
    });
    test('keep to the same frame when the numbers do not come out even', () => {
        const film = { video: [THREE[0], { ...THREE[1], len: 81, rate: 1.1 }, clip('v3', [171, 90])], text: [words('t1', [140, 20])] };
        expect(places(change(project(film), rate(1)))).toMatchObject({ t1: [145, 22] });
    });
    const leaving = (span: number) => words('t1', [100, 60], { animation: { in: 'none', out: 'fade', duration: 10, offset: 0, span } }), key = (frame: number, x: number) => ({ frame, x, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' });
    test('still leave at their end, and a picture over the clip moves as it did', () => {
        const next = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, keyframes: [key(0, .2), key(50, .8)] })], text: [leaving(60)] }), rate(.5));
        expect(next.text[0]).toMatchObject({ start: 110, len: 120, animation: { out: 'fade', duration: 10, span: 120 } });
        expect(next.video[3]).toMatchObject({ start: 110, len: 120, keyframes: [{ frame: 0, x: .2 }, { frame: 100, x: .8 }] });
    });
    test('a picture that flies in with the next clip still does, and one that moves at the cut moves there, also where a gap stays before it', () => {
        const sticker = (place: Place, points: [number, number][]) => [...THREE, clip('v4', place, { ...row2, ...photo, keyframes: points.map(([frame, x]) => key(frame, x)) })];
        const points = (film: Film, times: number) => { const { start, keyframes } = change(project(film), rate(times)).video[3]; return [start, ...keyframes!.map(({ frame }) => frame)]; };
        expect([2, .5].map(times => points({ video: sticker([180, 60], [[0, -.3], [20, .8]]) }, times))).toEqual([[135, 0, 20], [270, 0, 20]]);
        expect(points({ video: sticker([0, 270], [[0, .2], [180, .8]]), audio: [voice('a1', [100, 80])] }, 2)).toEqual([0, 0, 180]);
    });
    test('a picture over a very fast clip keeps each point of its movement, on a frame of its own', () => {
        const quick = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, keyframes: [key(0, .2), key(2, .4), key(4, .6), key(59, .8)] })] }), rate(8));
        expect([quick.video[3].len, quick.video[3].keyframes!.map(({ frame }) => frame)]).toEqual([7, [0, 1, 2, 7]]);
    });
    test('a mask and a look that change keep to the clip, and so does a title that was made to leave earlier', () => {
        const masks = [0, 40].map(frame => ({ frame, x: .5, y: .5, width: .5 + frame / 100, height: .5, rotation: 0, feather: 0, easing: 'linear' })), looks = [0, 40].map(frame => parameterKeyframe(THREE[0], frame));
        const moving = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, mask: 'circle', maskKeyframes: masks, parameterKeyframes: looks })], text: [leaving(20)] }), rate(4));
        expect([moving.video[3].len, ...[moving.video[3].maskKeyframes, moving.video[3].parameterKeyframes].map(points => points!.map(({ frame }) => frame)), moving.text[0].animation!.span]).toEqual([15, [0, 10], [0, 10], 1]);
    });
    test('of many short words still have each of them when the clip is over in a moment', () => {
        const spoken = Array.from({ length: 12 }, (_, k) => ({ text: `w${k}`, start: k * 5, len: 4 }));
        const next = change(project({ text: [words('t1', [100, 60], { caption: true, text: spoken.map(({ text }) => text).join(' '), words: spoken, wordsEstimated: false })] }), rate(8), 'v2', LOUD);
        expect(next.text[0].words).toHaveLength(12);
        expect(places(next)).toMatchObject({ v2: [90, 11], v3: [101, 90] });
    });
    test('in the last frames of a very fast clip do not reach the next ones', () => {
        expect(places(change(project({ text: [words('t1', [175, 5]), words('t2', [180, 30])] }), rate(8)))).toMatchObject({ v2: [90, 11], t1: [100, 1], t2: [101, 30] });
        expect(places(change(project({ text: [words('t1', [100, 2])] }), rate(8)))).toMatchObject({ t1: [92, 1] });
    });
});

describe('a second video row', () => {
    const over = (place: Place, extra: Partial<Clip> = {}) => ({ video: [...THREE, clip('v4', place, { ...row2, ...extra })] });
    test('a clip over the next one goes with it, and so does one that lies across the cut. One that lies on this clip stays', () => {
        expect(twiceAndHalf(over([200, 30]))).toEqual([{ ...JOINED[0], v4: [155, 30] }, { ...JOINED[1], v4: [290, 30] }]);
        expect(twiceAndHalf(over([150, 60]))).toEqual([{ ...JOINED[0], v3: [165, 90], v4: [135, 60] }, { ...JOINED[1], v4: [240, 60] }]);
        expect(slower(over([100, 60]))).toEqual({ ...JOINED[1], v4: [100, 60] });
    });
    test('a clip that begins a moment before the next one, and lies mostly on that, goes with it', () => {
        expect(twiceAndHalf(over([172, 60]))).toEqual([{ ...JOINED[0], v3: [143, 90], v4: [135, 60] }, { ...JOINED[1], v4: [262, 60] }]);
    });
    test('the next clip may begin there before this one ends, and what lies on it goes with it', () => {
        const film = { video: [clip('v1', [0, 90]), clip('v2', [70, 60], row2), clip('v3', [140, 90])], audio: [own('a1', 100, 'tap-click')], text: [words('t1', [100, 30])] };
        expect(slower(film, {}, 'v1')).toEqual({ v1: [0, 180], v2: [160, 60], v3: [230, 90], a1: [190, 6], t1: [190, 30] });
    });
    test('the next clip may begin behind this one well before it ends, where nothing else played: it still comes after it', () => {
        const turns = (more: Film = {}) => ({ video: [clip('v1', [0, 105]), clip('v2', [90, 105], row2), clip('v3', [180, 90])], ...more });
        expect(slower(turns())).toEqual({ v1: [0, 105], v2: [90, 210], v3: [285, 90] });
        expect(slower(turns({ audio: [voice('a1', [183, 60])], text: [words('t1', [185, 40])] }))).toEqual({ v1: [0, 105], v2: [90, 210], v3: [285, 90], a1: [288, 60], t1: [290, 40] });
    });
    test('words and effects that begin with the next clip go with it, also while this one still plays', () => {
        const film = { video: [THREE[0], clip('v2', [90, 100], row2), THREE[2]], audio: [own('a1', 180, 'tap-click')], text: [words('t1', [180, 40]), said('t2', [185, 40])] };
        expect(slower(film)).toEqual({ v1: [0, 90], v2: [90, 200], v3: [280, 90], a1: [280, 6], t1: [280, 40], t2: [285, 40] });
    });
    test('words and effects that were put on a clip in front keep to that one', () => {
        const film = { ...over([140, 30]), audio: [own('a1', 138, 'tap-click')], text: [words('t1', [140, 30])] };
        expect(twiceAndHalf(film)).toEqual([{ ...JOINED[0], v3: [165, 90], v4: [135, 30], a1: [133, 6], t1: [135, 30] }, { ...JOINED[1], v4: [140, 30], a1: [138, 6], t1: [140, 30] }]);
        const names = { video: [clip('v1', [0, 400]), clip('v2', [60, 40], row2), clip('v3', [110, 40], row2)], text: [words('t1', [60, 40]), words('t2', [110, 40])] };
        expect(twiceAndHalf(names)).toEqual([{ v1: [0, 400], v2: [60, 20], v3: [110, 40], t1: [60, 20], t2: [110, 40] }, { v1: [0, 400], v2: [60, 80], v3: [140, 40], t1: [60, 80], t2: [140, 40] }]);
    });
    test('words belong to the picture that begins nearest to them, before or after. When two begin there, to the one in front', () => {
        const rows = { video: [clip('v1', [0, 400]), clip('v2', [98, 62], row2), clip('v3', [110, 50], { trackId: 'video-2' })], text: [words('t1', [100, 60])], tracks: { 'video-2': {} } };
        expect(slower(rows)).toEqual({ v1: [0, 400], v2: [98, 124], v3: [110, 50], t1: [102, 120] });
        expect(twiceAndHalf({ video: [clip('v1', [0, 400]), clip('v2', [0, 60], row2)], text: [words('t1', [0, 60])] })).toEqual([{ v1: [0, 400], v2: [0, 30], t1: [0, 30] }, { v1: [0, 400], v2: [0, 120], t1: [0, 120] }]);
    });
    test('words over a cutaway and over a cut behind it belong to the film behind it', () => {
        const cut = (gap: number) => ({ video: [clip('v1', [0, 130]), clip('v3', [130 + gap, 300]), clip('v2', [90, 90], row2)], text: [words('t1', [40, 140])] });
        expect(twiceAndHalf(cut(0)).map(({ t1 }) => t1)).toEqual([[40, 140], [40, 140]]);
        expect(twiceAndHalf(cut(14))).toEqual([{ v1: [0, 130], v2: [90, 45], v3: [135, 300], t1: [40, 131] }, { v1: [0, 130], v2: [90, 180], v3: [144, 300], t1: [40, 140] }]);
        const hidden = { video: [clip('v1', [0, 100]), clip('v4', [100, 80]), clip('v2', [90, 90], row2), clip('v3', [180, 90])], text: [words('t1', [70, 60])] };
        expect(slower(hidden, { unseen: { v1: [{ from: 90, to: 100 }], v4: [{ from: 100, to: 180 }] } })).toEqual({ v1: [0, 100], v2: [90, 180], v3: [270, 90], v4: [100, 80], t1: [70, 60] });
    });
    test('a clip there that began first and hides a gap keeps hiding it, so only the clip changes when words need that gap', () => {
        const film = (len: number) => ({ video: [...THREE.slice(0, 2), clip('v3', [240, 90]), clip('v4', [60, 180], row2)], text: [words('t1', [200, len])] });
        expect(slower(film(60))).toEqual(onlyTheClip(film(60))[1]);
        expect(slower(film(30))).toEqual({ ...JOINED[1], v3: [270, 90], v4: [60, 180], t1: [200, 30] });
    });
    test('a still picture stays on the same pictures, such as a logo or a sticker', () => {
        expect(twiceAndHalf(over([0, 270], photo))).toEqual([{ ...JOINED[0], v4: [0, 225] }, { ...JOINED[1], v4: [0, 360] }]);
        expect(twiceAndHalf(over([100, 60], photo))).toEqual([{ ...JOINED[0], v4: [95, 30] }, { ...JOINED[1], v4: [110, 120] }]);
        expect(twiceAndHalf(over([150, 60], photo))).toEqual([{ ...JOINED[0], v4: [120, 45] }, { ...JOINED[1], v4: [210, 90] }]);
        const cutaway = { video: [clip('v1', [0, 400]), clip('v2', [90, 90], row2), clip('v4', [100, 60], { ...photo, trackId: 'video-2' })], tracks: { 'video-2': {} } };
        expect(twiceAndHalf(cutaway)).toEqual([{ v1: [0, 400], v2: [90, 45], v4: [95, 30] }, { v1: [0, 400], v2: [90, 180], v4: [110, 120] }]);
    });
    const beside = (place: Place, trackId: string) => ({ video: [...over([100, 60]).video, clip('v5', place, { ...photo, trackId })], tracks: { 'video-2': {} } });
    test('a still picture beside a clip that stays whole stays whole too, unless it lies over all of this clip', () => {
        for (const row of ['video-1', 'video-2']) {
            expect(twiceAndHalf(beside([160, 20], row))).toEqual([onlyTheClip(beside([160, 20], row))[0], { ...JOINED[1], v4: [100, 60], v5: [160, 20] }]);
            expect(twiceAndHalf(beside([160, 50], row))).toEqual([{ ...JOINED[0], v3: [160, 90], v4: [100, 60], v5: [160, 30] }, { ...JOINED[1], v4: [100, 60], v5: [250, 50] }]);
        }
        expect(twiceAndHalf(beside([0, 270], 'video-2'))).toMatchObject([{ v3: [160, 90], v5: [0, 250] }, { v3: [270, 90], v5: [0, 360] }]);
        const logo = { video: [...THREE, clip('v4', [90, 90], { ...row2, ...photo }), clip('v5', [90, 80], { trackId: 'video-2' })], tracks: { 'video-2': {} } };
        expect(slower(logo)).toEqual({ ...JOINED[1], v4: [90, 180], v5: [90, 80] });
        expect(slower(beside([150, 40], 'video-2'))).toEqual({ ...JOINED[1], v4: [100, 60], v5: [240, 40] });
    });
    test('and does not hide black, so a film that would show more of it stays as it is, with or without a logo', () => {
        const film = (...logos: Place[]) => ({ video: [THREE[0], clip('v2', [90, 180]), clip('v3', [270, 90]), clip('v4', [150, 120], { ...photo, ...row2 }), ...logos.map((place, k) => clip(`v${k + 5}`, place, { ...photo, trackId: `video-${k + 2}` }))],
            audio: [voice('a1', [0, 360])], tracks: { 'video-2': {}, 'video-3': {}, 'video-4': {} } });
        for (const logos of [[], [[0, 360]], [[100, 260]], [[0, 360], [100, 260]], [[0, 360], [0, 360], [0, 360]]] as Place[][]) expect(faster(film(...logos))).toMatchObject({ v2: [90, 90], v3: [270, 90], v4: [150, 120], a1: [0, 360] });
    });
    test('words on a part of it that goes keep to the clip', () => {
        const film = { video: [clip('v1', [0, 100]), clip('v2', [100, 140]), clip('v3', [240, 180]), clip('v4', [140, 30], row2), clip('v5', [196, 70], { ...row2, ...photo })], text: [words('t1', [210, 20]), words('t2', [250, 30])] };
        expect(faster(film)).toEqual({ v1: [0, 100], v2: [100, 70], v3: [170, 180], v4: [140, 30], v5: [170, 26], t1: [155, 10], t2: [180, 30] });
    });
    test('and so do two still pictures there, also where one of them lies under that clip', () => {
        const two = { ...beside([90, 20], 'video-1'), tracks: { 'video-2': {}, 'video-3': {} } }, under = clip('v6', [120, 20], { ...photo, trackId: 'video-2' });
        expect(places(change(project({ ...two, video: [...THREE, clip('v4', [115, 65], { trackId: 'video-3' }), two.video[4], under] }), rate(.5)))).toMatchObject({ v4: [115, 65], v5: [90, 20], v6: [120, 20] });
    });
    test('and so does a still picture beside one that was put over this clip on its own row', () => {
        for (const extra of [{}, photo]) expect(faster({ video: [...THREE, clip('v4', [90, 30], extra), clip('v5', [130, 20], { ...photo, ...row2 })] })).toEqual({ v1: [0, 90], v2: [90, 45], v3: [150, 90], v4: [90, 30], v5: [130, 20] });
    });
    test('and goes with the clip that it was put on', () => {
        const film = { video: [clip('v1', [0, 60]), clip('v2', [20, 80], row2), clip('v3', [100, 90]), clip('v4', [20, 40], { ...photo, trackId: 'video-2' })], audio: [own('a1', 20, 'tap-click')], tracks: { 'video-2': {} } };
        expect(slower(film, {}, 'v1')).toEqual({ v1: [0, 120], v2: [80, 80], v3: [160, 90], v4: [80, 40], a1: [80, 6] });
    });
    test('a picture that was cut out is made for its own length, and moves like any other clip', () => {
        expect(twiceAndHalf(over([100, 60], { ...photo, semanticMask: mask }))).toEqual(twiceAndHalf(over([100, 60])));
    });
    test('a clip that lies over another one leaves the film alone', () => {
        for (const place of [[100, 60], [120, 60], [150, 60]] as Place[]) { const film = { ...over(place), text: [said('t1', [125, 30])] }; expect(twiceAndHalf(film, LOUD, 'v4')).toEqual(onlyTheClip(film, 'v4')); }
    });
    test('unless it hides how that one ends: then it is the one before the next', () => {
        expect(twiceAndHalf(over([120, 60]), { unseen: { v2: [{ from: 120, to: 180 }] } }, 'v4')[1]).toEqual({ v1: [0, 90], v2: [90, 90], v3: [240, 90], v4: [120, 120] });
    });
    const talk = (len: number, ...inserts: Place[]) => ({ video: [clip('v1', [0, len]), ...inserts.map((place, k) => clip(`v${k + 2}`, place, row2))] });
    test('which goes on behind it where it hides a cut, also when it ends just after that cut', () => {
        for (const len of [32, 40, 44, 46]) expect(slower({ video: [...THREE, clip('v4', [60, len], row2)] }, {}, 'v4')).toEqual({ v1: [0, 90], v2: [90, 90], v3: [180, 90], v4: [60, 2 * len] });
        expect(places(change(project({ video: [...THREE, clip('v4', [60, 40], row2)] }), rate(.25), 'v4'))).toEqual({ v1: [0, 90], v2: [210, 90], v3: [300, 90], v4: [60, 160] });
        const inARow = [clip('v1', [0, 105]), clip('v2', [105, 150]), clip('v3', [255, 150]), clip('v4', [40, 75], row2), clip('v5', [115, 60], row2), clip('v6', [175, 60], row2)];
        expect(slower({ video: inARow }, {}, 'v4')).toEqual({ v1: [0, 105], v2: [180, 150], v3: [330, 150], v4: [40, 150], v5: [190, 60], v6: [250, 60] });
    });
    test('but it does not cover the next one on its own row', () => {
        expect(slower(talk(400, [90, 90], [180, 90]))).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90] });
        expect(slower(talk(500, [90, 90], [180, 90], [280, 50], [450, 30]))).toEqual({ v1: [0, 500], v2: [90, 180], v3: [270, 90], v4: [360, 50], v5: [450, 30] });
        expect(slower(talk(500, [90, 90], [280, 50], [180, 90]))).toEqual({ v1: [0, 500], v2: [90, 180], v3: [360, 50], v4: [270, 90] });
        const two = talk(180, [90, 60], [150, 60]);
        expect(slower({ video: [...two.video, clip('v4', [180, 300])] })).toEqual({ v1: [0, 180], v2: [90, 120], v3: [210, 60], v4: [180, 300] });
    });
    test('which may be a still picture, and takes its caption along', () => {
        const [v1, v2, v3] = talk(400, [90, 90], [180, 90]).video;
        expect(slower({ video: [v1, v2, { ...v3, ...photo }] })).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90] });
        expect(slower({ video: [...silently([v1]), v2, v3], text: [said('t1', [175, 40])] })).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90], t1: [265, 40] });
    });
    test('unless that one would outlast the clip that it lies over, and a faster one does not pull it closer', () => {
        for (const film of [talk(300, [90, 90], [180, 90]), talk(400, [90, 90], [300, 90])]) expect(slower(film)).toEqual(onlyTheClip(film)[1]);
        expect(faster(talk(400, [90, 90], [180, 90]))).toEqual(onlyTheClip(talk(400, [90, 90], [180, 90]))[0]);
    });
    test('nor where that one is no cutaway but one of the clips that play by turns, and would come to hide the one after it', () => {
        const turns = { video: [clip('v1', [0, 60]), clip('v2', [40, 50], row2), clip('v3', [70, 60]), clip('v4', [120, 140], row2), clip('v5', [240, 100])] };
        expect(slower(turns)).toEqual(onlyTheClip(turns)[1]);
    });
    test('nor where that one hides a gap and would come to lie over the clip after it', () => {
        const film = { video: [clip('v1', [0, 190]), clip('v4', [210, 300]), clip('v2', [90, 90], row2), clip('v3', [180, 40], row2)] };
        expect(slower(film)).toEqual(onlyTheClip(film)[1]);
    });
    test('nor where a clip in front would come to hide that one, or more of it', () => {
        const behind = (place: Place) => { const film = talk(500, [90, 60], [150, 60]); return { video: [...film.video, clip('v4', place, { trackId: 'video-2' })], tracks: { 'video-2': {} } }; };
        for (const place of [[230, 30], [200, 60]] as Place[]) expect(slower(behind(place))).toEqual(onlyTheClip(behind(place))[1]);
        for (const place of [[100, 30], [155, 30]] as Place[]) expect(slower(behind(place))).toEqual({ v1: [0, 500], v2: [90, 120], v3: [210, 60], v4: place });
    });
    test('an effect stays on its end, also where another effect keeps to the clip behind it', () => {
        const film = { video: [clip('v1', [0, 400]), clip('v2', [90, 90], row2)], audio: [own('a1', 172, 'soft-impact'), own('a2', 20, 'tap-click')] };
        expect(twiceAndHalf(film)).toEqual([{ v1: [0, 400], v2: [90, 45], a1: [127, 30], a2: [20, 6] }, { v1: [0, 400], v2: [90, 180], a1: [262, 30], a2: [20, 6] }]);
    });
    const [, v2, v3] = silently(THREE).map(picture => ({ ...picture, ...row2 })), cutaways = (more: Film = {}) => ({ video: [clip('v1', [0, 400]), v2, v3], audio: [taken('a3', v3)], ...more });
    test('the next one there takes its own sound along', () => {
        expect(slower(cutaways())).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90], a3: [270, 90] });
        expect(slower(cutaways({ audio: [clip('a1', [0, 400])], tracks: { 'audio-0': locked } }))).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90], a1: [0, 400] });
    });
    test('but not a sound that is locked or belongs to another picture too, nor over another clip: then only the clip changes', () => {
        const twoPictures = (start: number) => cutaways({ video: [clip('v1', [0, 800]), v2, v3, { ...v3, id: 'v4', start, in: start - 180 }], audio: [clip('a3', [180, start - 90], { mediaId: 'film3' })] });
        const held = [cutaways({ tracks: { 'audio-0': locked } }), twoPictures(300), twoPictures(500), cutaways({ video: [clip('v1', [0, 300]), v2, v3, clip('v4', [300, 100])] })];
        for (const film of held) expect(slower(film)).toEqual(onlyTheClip(film)[1]);
    });
    test('nor where it would hide a clip behind it that could be seen for half a second', () => {
        const over = (last: number, more: Film = {}) => ({ video: [clip('v1', [0, 90]), clip('v4', [90, 100]), clip('v5', [190, last]), v2, v3], ...more }), behind = { v1: [0, 90], v4: [90, 100] };
        expect(slower(over(185))).toEqual({ ...behind, v5: [190, 185], v2: [90, 180], v3: [270, 90] });
        expect(slower(over(184))).toEqual({ ...behind, v5: [190, 184], v2: [90, 180], v3: [180, 90] });
        const third = { trackId: 'video-2' }, threeRows = (video: Clip[], hidden = false) => slower({ video, tracks: { 'video-2': { hidden } } });
        expect(threeRows([...over(184).video, clip('v6', [0, 374], third)], true)).toMatchObject({ v3: [180, 90] });
        expect(threeRows([...over(184).video, clip('v6', [0, 374], { ...photo, ...third })])).toMatchObject({ v3: [180, 90] });
        expect(threeRows([...over(185).video.slice(0, 3), clip('v6', [360, 40], row2), { ...v2, ...third }, { ...v3, ...third }])).toMatchObject({ v3: [180, 90] });
        const hiddenAnyway = { video: [clip('v1', [0, 90]), clip('v4', [90, 120]), clip('v5', [210, 300]), clip('v2', [90, 60], row2), clip('v3', [200, 60], row2)] };
        expect(slower(hiddenAnyway)).toEqual({ v1: [0, 90], v4: [90, 120], v5: [210, 300], v2: [90, 120], v3: [210, 60] });
    });
    test('nor where a title or a sticker on it cannot follow', () => {
        const film = cutaways(), sticker = { video: [...film.video, clip('v4', [100, 30], { trackId: 'video-2' }), clip('v5', [200, 20], { ...photo, trackId: 'video-2' })], audio: [], tracks: { 'video-2': {} } };
        for (const held of [cutaways({ audio: [], text: [words('t1', [180, 60])], tracks: { 'text-0': locked } }), sticker]) expect(slower(held)).toEqual(onlyTheClip(held)[1]);
    });
    test('nor where its sound or its title would meet a voice or words that stay', () => {
        for (const film of [cutaways({ audio: [taken('a3', v3), voice('a1', [280, 90])] }), cutaways({ text: [words('t1', [180, 60]), words('t2', [275, 60])] })]) expect(slower(film)).toEqual(onlyTheClip(film)[1]);
    });
    test('but its sound may come to lie over a song, over a voice for less than half a second, and over one that it already lay over', () => {
        for (const sound of [clip('a1', [280, 90]), voice('a1', [350, 50]), voice('a1', [150, 250])]) expect(slower(cutaways({ audio: [taken('a3', v3), sound] }))).toMatchObject({ v3: [270, 90], a3: [270, 90], a1: [sound.start, sound.len] });
    });
    test('a still picture behind the clips gets longer with them, and words on a clip there belong to the clip', () => {
        const film = { video: [clip('v1', [0, 270], { mediaId: 'photo1' }), clip('v2', [90, 90], row2), clip('v3', [180, 90], row2)], text: [words('t1', [100, 30])] };
        expect(twiceAndHalf(film)).toEqual([{ ...onlyTheClip(film)[0], t1: [95, 15] }, { v1: [0, 360], v2: [90, 180], v3: [270, 90], t1: [110, 60] }]);
        const key = (frame: number) => ({ frame, x: .5, y: .5, scale: 1 + frame / 1000, rotation: 0, opacity: 1, easing: 'linear' }), [photo1, ...rest] = film.video;
        expect(change(project({ video: [{ ...photo1, keyframes: [0, 45, 269].map(key) }, ...rest] }), rate(.5)).video[0].keyframes!.map(({ frame }) => frame)).toEqual([0, 45, 359]);
        expect(slower({ video: [clip('v1', [0, 180], { mediaId: 'photo1' }), { ...THREE[1], ...row2 }, THREE[2]] })).toEqual({ v1: [0, 270], v2: [90, 180], v3: [270, 90] });
        const two = { video: [clip('v1', [0, 100], { mediaId: 'photo1' }), clip('v4', [100, 170], photo), ...film.video.slice(1)] };
        expect(slower(two)).toEqual({ v1: [0, 100], v2: [90, 180], v3: [270, 90], v4: [100, 260] });
    });
    test('a still picture behind them on a locked row cannot, so the clip only pushes the next one in front of it along', () => {
        const held = { video: [clip('v1', [0, 600], { mediaId: 'photo1' }), clip('v2', [90, 180], row2), clip('v3', [270, 60], row2)], text: [words('t1', [200, 100])], tracks: { 'video-0': locked } };
        expect(slower(held)).toEqual({ v1: [0, 600], v2: [90, 360], v3: [450, 60], t1: [310, 140] });
        const hidden = { video: [clip('v1', [0, 180], { mediaId: 'photo1' }), clip('v2', [90, 90], row2), clip('v3', [180, 90], row2)], tracks: { 'video-0': locked } };
        expect(slower(hidden, { unseen: { v1: [{ from: 90, to: 180 }] } })).toEqual({ v1: [0, 180], v2: [90, 180], v3: [270, 90] });
    });
    test('words that begin once the next clip does belong to that one, also while the one behind it still plays', () => {
        const film = (place: Place, make: typeof said) => ({ video: [clip('v1', [0, 120]), clip('v2', [90, 90], row2), clip('v3', [180, 90])], text: [make('t1', place)] });
        for (const make of [said, words]) expect([film([90, 30], make), film([100, 40], make), film([110, 40], make)].map(turns => twiceAndHalf(turns).map(({ t1 }) => t1))).toEqual([[[90, 15], [90, 60]], [[95, 20], [110, 80]], [[100, 20], [130, 80]]]);
    });
    test('a caption ends with the clip that says it, so that is who it goes with', () => {
        const turns = (next: number, text: TextClip) => ({ video: [clip('v1', [0, 120]), clip('v2', [90, 90], row2), clip('v3', [next, 90])], text: [text] }), t1 = (film: Film) => twiceAndHalf(film).map(after => after.t1);
        for (const place of [[60, 50], [80, 40]] as Place[]) expect(t1(turns(180, said('t1', place)))).toEqual([place, place]);
        expect(t1(turns(130, said('t1', [90, 40])))).toEqual([[90, 20], [90, 80]]);
    });
    test('the order in which the project lists the clips does not matter, only their rows do', () => {
        expect(slower({ video: [clip('v2', [30, 60], row2), clip('v1', [0, 400])], text: [said('t1', [35, 30])] })).toEqual({ v1: [0, 400], v2: [30, 120], t1: [35, 30] });
    });
    test('the next clip is the one that begins where this one is last seen alone', () => {
        const interrupted = { video: [clip('v1', [0, 105]), clip('v4', [120, 30]), clip('v2', [90, 105], row2), clip('v3', [180, 90])] };
        expect(slower(interrupted)).toEqual({ v1: [0, 105], v2: [90, 210], v3: [285, 90], v4: [120, 30] });
        const forHalfASecond = { video: [clip('v1', [0, 130]), clip('v3', [145, 300]), clip('v2', [90, 90], row2)] };
        expect(slower(forHalfASecond)).toEqual({ v1: [0, 130], v2: [90, 180], v3: [235, 300] });
    });
});
