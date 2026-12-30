import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kindOfRow, filterRows, libraryItems, readView, VIEW_KEY } from '../app/veyrnox/_lib/libraryFilter.js';

const MODELS = [{ id: 'seedream-4', kind: 'image' }, { id: 'wan-2.5-kie', kind: 'video' }, { id: 'ace-step', kind: 'audio' }];
const ROWS = [
    { job_id: 'a', state: 'succeeded', model_id: 'seedream-4', mime_type: 'image/png' },
    { job_id: 'b', state: 'queued', model_id: 'wan-2.5-kie' },
    { job_id: 'c', state: 'failed', model_id: 'ace-step' },
    { job_id: 'd', state: 'succeeded', model_id: 'gone-model' },
];

test('a row is typed by its file, else by the model that ran it', () => {
    assert.equal(kindOfRow(ROWS[0], MODELS), 'image');
    assert.equal(kindOfRow(ROWS[1], MODELS), 'video', 'queued: no file yet, the model says video');
    assert.equal(kindOfRow({ model_id: 'seedream-4', mime_type: 'video/mp4' }, MODELS), 'video', 'the file wins');
    assert.equal(kindOfRow(ROWS[3], MODELS), null);
    assert.equal(kindOfRow(ROWS[1], undefined), null);
});

test('state and type filters combine; an unknown type only shows under All types', () => {
    const ids = (f) => filterRows(ROWS, f, MODELS).map((r) => r.job_id).join('');
    assert.equal(ids({}), 'abcd');
    assert.equal(ids({ kind: 'video' }), 'b');
    assert.equal(ids({ state: 'succeeded' }), 'ad');
    assert.equal(ids({ state: 'succeeded', kind: 'image' }), 'a');
    assert.equal(ids({ state: 'failed', kind: 'image' }), '');
});

test('Audio is told apart as songs, and as sounds and voices', () => {
    const rows = [
        { job_id: 'song', model_id: 'ace-step', mime_type: 'audio/mpeg' },
        { job_id: 'effect', model_id: 'elevenlabs-sfx-v2', mime_type: 'audio/mpeg' },
        { job_id: 'voice', model_id: 'reader-one', mime_type: 'audio/mpeg' },
        { job_id: 'saved', model_id: 'suno-sounds', mime_type: 'audio/mpeg', music_song: { id: 's', trashed: false } },
        { job_id: 'clip', model_id: 'wan-2.5-kie', mime_type: 'video/mp4' },
    ];
    const models = [...MODELS, { id: 'reader-one', kind: 'audio', modality: 'text-to-speech' }];
    const ids = (kind) => filterRows(rows, { kind }, models).map((r) => r.job_id);
    assert.deepEqual(ids('music'), ['song', 'saved'], 'a creation saved as a song is a song whatever made it');
    assert.deepEqual(ids('sound'), ['effect', 'voice']);
});

test('a song in the Music Trash leaves the Library and comes back when it is restored', () => {
    const row = (trashed) => ({ job_id: 'a', state: 'succeeded', model_id: 'ace-step', music_song: { id: 's', trashed } });
    assert.deepEqual(libraryItems([row(true), ROWS[1]]).map((r) => r.job_id), ['b']);
    assert.equal(libraryItems([row(false)]).length, 1);
});

test('the saved layout is read safely', () => {
    const store = (v) => ({ getItem: (k) => (k === VIEW_KEY ? v : null) });
    assert.equal(readView(store('list')), 'list');
    assert.equal(readView(store('weird')), 'grid');
    assert.equal(readView(store(null)), 'grid');
    assert.equal(readView({ getItem() { throw new Error('blocked'); } }), 'grid');
});

test('the Library page filters through the helper and offers both controls', () => {
    const page = readFileSync(new URL('../app/veyrnox/app/library/page.js', import.meta.url), 'utf8');
    assert.match(page, /filterRows\(shown, \{ state: tab, kind, shape, favourites: favOnly \? favourites : null \}, models, selected\)/);
    assert.match(page, /data-testid="library-types"/);
    assert.match(page, /data-testid="library-layout"/);
});

test('shape filters apply to Video only; unknown and ambiguous match only All shapes', () => {
    const rows = [{ video_width: 1080, video_height: 1920 }, { video_width: 1920, video_height: 1080 }, { video_width: 1000, video_height: 1000 }, {}, { shape_ambiguous: true, video_width: 1000, video_height: 1000 }].map((row, i) => ({ ...row, job_id: String(i), mime_type: 'video/mp4' }));
    for (const [shape, id] of [['portrait', '0'], ['landscape', '1'], ['square', '2']]) assert.deepEqual(filterRows(rows, { kind: 'video', shape }, []).map(r => r.job_id), [id]);
    assert.equal(filterRows(rows, { kind: 'video', shape: 'all' }, []).length, 5);
    assert.equal(filterRows(rows, { kind: 'all', shape: 'square' }, []).length, 5);
});

test('selected mismatches remain visible under a shape filter until unticked', () => {
    const portrait = { job_id: 'portrait', state: 'succeeded', mime_type: 'video/mp4', video_width: 1080, video_height: 1920 };
    const landscape = { ...portrait, job_id: 'landscape', video_width: 1920, video_height: 1080 };
    const rows = [portrait, landscape], filters = { kind: 'video', shape: 'portrait' };
    assert.deepEqual(filterRows(rows, filters, [], ['portrait', 'landscape']), rows);
    assert.deepEqual(filterRows(rows, filters, [], ['portrait']), [portrait]);
    assert.deepEqual(filterRows(rows, { ...filters, state: 'failed' }, [], ['landscape']), []);
    assert.deepEqual(filterRows(rows, { ...filters, favourites: ['portrait'] }, [], ['landscape']), [portrait]);
});
