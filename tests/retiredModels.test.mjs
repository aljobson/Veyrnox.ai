import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test' });
const { RETIRED_MODELS, retiredModel } = await import('../lib/retiredModels.js');
const { MODELS } = await import('../app/veyrnox/_lib/tokens.js');
const { audioHalf } = await import('../lib/audioHalf.mjs');
const { kindOfRow, filterRows } = await import('../app/veyrnox/_lib/libraryFilter.js');
const { serverRow, hydrateFromHistory } = await import('../app/veyrnox/_lib/libraryRows.js');
const list = await import('../app/api/v1/jobs/route.js');
const detail = await import('../app/api/v1/jobs/[id]/route.js');

const SQL = new URL('../packages/db/schema/supabase/', import.meta.url);
const id = (n) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const row = (n, model_id, extra = {}) => ({
    job_id: id(n), state: 'STORED', credits: 4, model_id, error_code: null,
    created_at: '2026-09-21T10:00:00Z', label: '', has_asset: true, ...extra,
});
const headers = { 'x-veyrnox-auth-id': 'auth-user-1' };

// One database: the two owner-checked functions and the assets table.
function database({ jobs = [], job = null, assets = [], splits = [], songs = [], versions = [] }) {
    const calls = [];
    globalThis.fetch = async (input) => {
        const url = new URL(input);
        calls.push(url);
        if (url.pathname.endsWith('/rpc/list_user_jobs')) return Response.json({ ok: true, jobs });
        if (url.pathname.endsWith('/rpc/get_user_job')) return Response.json(job ? { ok: true, ...job } : { ok: false, code: 'NOT_FOUND' });
        if (url.pathname.endsWith('/assets')) return assets instanceof Error ? Promise.reject(assets) : typeof assets === 'number' ? new Response('{}', { status: assets }) : Response.json(assets);
        if (url.pathname.endsWith('/music_stem_requests')) return splits instanceof Error ? Promise.reject(splits) : Response.json(splits);
        if (url.pathname.endsWith('/music_song_versions')) return versions instanceof Error ? Promise.reject(versions) : Response.json(versions);
        if (url.pathname.endsWith('/music_songs')) return Response.json(songs);
        throw new Error(`unexpected read: ${url.pathname}`);
    };
    return calls;
}
const readList = async () => (await (await list.GET(new Request('https://veyrnox.test/api/v1/jobs', { headers }))).json()).jobs;
const readJob = async (n) => (await detail.GET(new Request(`https://veyrnox.test/api/v1/jobs/${id(n)}`, { headers }), { params: Promise.resolve({ id: id(n) }) })).json();

test('every model a migration switched off for good is in the retired list', () => {
    const active = new Map();
    for (const file of readdirSync(SQL).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort()) {
        const sql = readFileSync(new URL(file, SQL), 'utf8').replace(/--.*$/gm, '');
        for (const [, body] of sql.matchAll(/UPDATE\s+(?:public\.)?model_catalog\b([\s\S]*?);/gi)) {
            const [set, ...where] = body.split(/\bWHERE\b/i);
            const on = /\bactive\s*=\s*(true|false)/i.exec(set)?.[1].toLowerCase();
            if (!on) continue;
            // Only the ids: `id = 'x'`, `id IN (...)`.
            for (const [, one, many] of where.join(' ').matchAll(/\bid\s*(?:=\s*'([^']+)'|IN\s*\(([^)]*)\))/gi)) {
                for (const name of one ? [one] : [...many.matchAll(/'([^']+)'/g)].map((m) => m[1])) active.set(name, on === 'true');
            }
        }
    }
    const off = [...active].filter(([, on]) => !on).map(([name]) => name).sort();
    assert.ok(off.includes('sana-1.5-4.8b') && off.includes('latentsync') && off.length > 20, 'the migrations were read');
    assert.deepEqual(off.filter((name) => !retiredModel(name)), []);
    assert.deepEqual(Object.keys(RETIRED_MODELS).filter((name) => active.get(name)), [], 'a model that is sold is not retired');
});

test('a retired name never shows the id or the wholesale route, and prototype names are not models', () => {
    for (const [key, model] of Object.entries(RETIRED_MODELS)) {
        assert.notEqual(model.name, key);
        assert.doesNotMatch(model.name, /\b(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\b/i);
        assert.ok(['image', 'video', 'audio'].includes(model.kind), key);
    }
    assert.equal(retiredModel('nano-banana-pro-a1')?.name, 'Nano Banana Pro', 'the public id is understood too');
    for (const none of ['constructor', '__proto__', '', null, undefined, 7]) assert.equal(retiredModel(none), null);
});

for (const [model, { name, kind }] of Object.entries(RETIRED_MODELS)) {
    test(`${model}: an old creation keeps its type and name on the server and in the web Library`, async () => {
        const mime = { image: 'image/png', video: 'video/mp4', audio: 'audio/mpeg' }[kind];
        for (const assets of [[{ job_id: id(1), mime_type: mime, output_label: null }], [], new Error('offline')]) {
            database({ jobs: [row(1, model), row(2, model, { state: 'FAILED', has_asset: false })], job: row(1, model), assets });
            const jobs = await readList();
            for (const job of jobs) assert.deepEqual([job.output_kind, job.model_name], [kind, name]);
            const one = await readJob(1);
            assert.deepEqual([one.output_kind, one.model_name, one.model_id], [kind, name, model]);
            // Before the browser has read the file's own type.
            const shown = jobs.map((job) => serverRow(job, {}));
            assert.equal(filterRows(shown, { kind: kind === 'audio' ? audioHalf({ model_id: model }) : kind }, []).length, 2);
            assert.equal(shown[0].model_name, name);
        }
        // A row known only to this browser, without the account list.
        assert.equal(kindOfRow(hydrateFromHistory({ job_id: id(1), model_id: model, credits: 1 }), []), kind);
    });
}

test('the stored file type wins over any list, and answers for a model in no list', async () => {
    database({
        jobs: [row(1, 'sana-1.5-4.8b'), row(2, 'some-future-retired-model'), row(3, 'demucs-stems'), row(4, 'x')],
        assets: [{ job_id: id(1), mime_type: 'video/mp4', output_label: null }, { job_id: id(2), mime_type: 'image/webp', output_label: null },
            { job_id: id(3), mime_type: 'audio/mpeg', output_label: 'vocals' }, { job_id: id(4), mime_type: 'application/json', output_label: null }],
    });
    const jobs = await readList();
    assert.deepEqual(jobs.map((job) => job.output_kind), ['video', 'image', 'audio', undefined]);
    assert.equal('model_name' in jobs[1], false);
    assert.equal(kindOfRow({ model_id: 'm', output_kind: 'image' }, [{ id: 'm', kind: 'video' }]), 'image');
    assert.equal(kindOfRow({ model_id: 'm', mime_type: 'audio/mpeg', output_kind: 'image' }, []), 'audio', 'the file in hand wins');
});

test('the type is read only for jobs the owner-checked read returned, and only when there is a file', async () => {
    let calls = database({ jobs: [row(1, 'a'), row(2, 'a', { has_asset: false, state: 'SUBMITTED' })], assets: [{ job_id: id(9), mime_type: 'image/png', output_label: null }] });
    const jobs = await readList();
    const read = calls.filter((url) => url.pathname.endsWith('/assets'));
    assert.equal(read.length, 1, 'one read for the page');
    assert.equal(read[0].searchParams.get('job_id'), `in.(${id(1)})`);
    assert.equal(jobs.length, 2, 'a row for another job adds nothing');
    assert.ok(jobs.every((job) => !('output_kind' in job)));

    calls = database({ jobs: [row(1, 'a', { has_asset: false, state: 'SUBMITTED' })] });
    await readList();
    calls.push(...database({ job: row(1, 'a', { state: 'SUBMITTED' }) }));
    await readJob(1);
    const missing = database({ job: null, assets: [{ job_id: id(1), mime_type: 'image/png', output_label: null }] });
    assert.equal((await readJob(1)).error, 'not_found');
    for (const seen of [calls, missing]) assert.equal(seen.some((url) => url.pathname.endsWith('/assets')), false);
});

test('a failed type read changes nothing else in the answer', async () => {
    database({ jobs: [row(1, 'a')], job: row(1, 'a'), assets: [] });
    const [goodList, goodJob] = [await readList(), await readJob(1)];
    for (const assets of [500, new Error('offline')]) {
        database({ jobs: [row(1, 'a')], job: row(1, 'a'), assets });
        assert.deepEqual(await readList(), goodList);
        assert.deepEqual(await readJob(1), goodJob);
    }
});

test('the web shows the readable name, never offers a retired model, and the docs no longer offer Sana', () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.match(read('app/veyrnox/_components/LibraryJobCard.js'), /model\?\.name \|\| row\.model_name;[\s\S]*modelName \|\| row\.model_id/);
    assert.match(read('app/veyrnox/app/credits/page.js'), /retiredModel\(l\.model_id\)\?\.name/);
    assert.ok(!MODELS.some((model) => model.id === 'sana-1.5-4.8b'));
    assert.doesNotMatch(read('docs/product/PRD.md'), /\bsana\b/i);
});

test('a split into vocals and instrumental carries the name of its song, on the list and on the job', async () => {
    const zip = { job_id: id(1), mime_type: 'application/zip', output_label: null };
    const split = row(1, 'mureka-stems-v3');
    const known = { splits: [{ job_id: id(1), song_id: id(7) }], songs: [{ id: id(7), title: 'Night Drive' }] };
    let calls = database({ jobs: [split, row(2, 'a')], job: split, assets: [zip, { job_id: id(2), mime_type: 'image/png', output_label: null }], ...known });
    const jobs = await readList();
    assert.deepEqual(jobs.map((job) => [job.song_title, job.output_kind]), [['Night Drive', undefined], [undefined, 'image']]);
    const read = (table) => calls.filter((url) => url.pathname.endsWith(`/${table}`));
    assert.deepEqual(read('music_stem_requests').map((url) => url.searchParams.get('job_id')), [`in.(${id(1)})`], 'only the split is asked about');
    assert.equal((await readJob(1)).song_title, 'Night Drive');
    assert.equal(serverRow(jobs[0], {}).song_title, 'Night Drive');

    // No song found, or a failed read: the answer is what it was before.
    for (const without of [{}, { ...known, splits: new Error('offline') }, { ...known, songs: [] }]) {
        calls = database({ jobs: [split], job: split, assets: [zip], ...without });
        const [job] = await readList();
        assert.deepEqual([job.job_id, job.state, 'song_title' in job], [id(1), 'succeeded', false]);
    }
    // A page without a split costs no extra read.
    calls = database({ jobs: [row(2, 'a')], assets: [{ job_id: id(2), mime_type: 'image/png', output_label: null }] });
    await readList();
    assert.equal(read('music_stem_requests').length + read('music_songs').length, 0);
});

test('the Library card of a split is called after its song, and says what it is', async () => {
    const f = fixture('de', '/app/library', { messages: await appMessagesFor('de') });
    const { LibraryJobCard } = f.load('app/veyrnox/_components/LibraryJobCard.js');
    const draw = (extra) => f.render(React.createElement(LibraryJobCard, { models: [], row: { ...serverRow({ job_id: id(1), state: 'succeeded', credits: 4, model_id: 'mureka-stems-v3', has_asset: true, ...extra }, {}) } }));
    const html = draw({ song_title: 'Night Drive' });
    assert.match(html, />Night Drive</);
    assert.match(html, />Gesang und Instrumental</);
    assert.doesNotMatch(html, /mureka-stems-v3|00000001</);
    assert.match(draw({}), /mureka-stems-v3/, 'without a song it stays as it was');
});

test('a song saved on the Music page carries its saved title and the name Music sells it under (UAT 22 Dec I-2)', async () => {
    const wav = { job_id: id(1), mime_type: 'audio/wav', output_label: null };
    const song = row(1, 'ace-step-1.5', { label: 'warm synth pop about a harbour at night' });
    const saved = { versions: [{ job_id: id(1), song_id: id(7) }], songs: [{ id: id(7), title: 'Harbour Lights' }] };
    let calls = database({ jobs: [song, row(2, 'a')], job: song, assets: [wav, { job_id: id(2), mime_type: 'image/png', output_label: null }], ...saved });
    const jobs = await readList();
    assert.deepEqual(jobs.map((job) => [job.music_title, job.music_model_name, job.output_kind]), [['Harbour Lights', 'Veyrnox Music Pro', 'audio'], [undefined, undefined, 'image']]);
    const read = (table) => calls.filter((url) => url.pathname.endsWith(`/${table}`));
    assert.deepEqual(read('music_song_versions').map((url) => url.searchParams.get('job_id')), [`in.(${id(1)})`], 'only the audio is asked about');
    const one = await readJob(1);
    assert.deepEqual([one.music_title, one.music_model_name], ['Harbour Lights', 'Veyrnox Music Pro']);
    assert.deepEqual([serverRow(jobs[0], {}).music_title, serverRow(jobs[0], {}).music_model_name], ['Harbour Lights', 'Veyrnox Music Pro']);

    // Not saved on Music, or a failed read: the answer is what it was before.
    for (const without of [{}, { ...saved, versions: new Error('offline') }, { ...saved, songs: [] }]) {
        calls = database({ jobs: [song], job: song, assets: [wav], ...without });
        const [job] = await readList();
        assert.deepEqual([job.state, 'music_title' in job, 'music_model_name' in job], ['succeeded', false, false]);
    }
    // A page without audio costs no extra read.
    calls = database({ jobs: [row(2, 'a')], assets: [{ job_id: id(2), mime_type: 'image/png', output_label: null }] });
    await readList();
    assert.equal(read('music_song_versions').length, 0);
});

test('a saved song or its split says which song it is, and whether that song is in Trash', async () => {
    const song = row(1, 'ace-step-1.5'), split = row(2, 'mureka-stems-v3');
    const assets = [{ job_id: id(1), mime_type: 'audio/wav', output_label: null }, { job_id: id(2), mime_type: 'application/zip', output_label: null }];
    const known = (status) => ({ versions: [{ job_id: id(1), song_id: id(7) }], splits: [{ job_id: id(2), song_id: id(7) }], songs: [{ id: id(7), title: 'Harbour Lights', status }] });
    for (const [status, trashed] of [['active', false], ['trashed', true]]) {
        database({ jobs: [song, split], job: song, assets, ...known(status) });
        const jobs = await readList();
        assert.deepEqual(jobs.map((job) => job.music_song), [{ id: id(7), trashed }, { id: id(7), trashed }]);
        assert.deepEqual(serverRow(jobs[0], {}).music_song, { id: id(7), trashed });
        assert.deepEqual((await readJob(1)).music_song, { id: id(7), trashed });
    }
    // Two songs use one file (a crop keeps its source's): it stays listed while either is out of Trash, in any order.
    const pair = [{ job_id: id(1), song_id: id(7) }, { job_id: id(1), song_id: id(8) }];
    for (const versions of [pair, [...pair].reverse()]) {
        database({ jobs: [song], assets, versions, songs: [{ id: id(7), title: 'Harbour Lights', status: 'trashed' }, { id: id(8), title: 'Harbour crop', status: 'active' }] });
        assert.deepEqual((await readList())[0].music_song, { id: id(8), trashed: false });
    }
});

test('the Library card of a saved song offers Open in Songs in the place of Delete', () => {
    // The menu draws its entries once it is opened (e2e/authenticated-general.spec.mjs opens it).
    const card = readFileSync(new URL('../app/veyrnox/_components/LibraryJobCard.js', import.meta.url), 'utf8');
    assert.match(card, /\{row\.music_song \? <Link href=\{`\/app\/music\/songs\/\$\{row\.music_song\.id\}`\}[^>]*>\{t\('app\.library\.openInSongs'\)\}<\/Link>\s*: onDeleted \? <DeleteCreation /);
});

test('the Library card of a saved Music song shows its title and Veyrnox Music Pro, not the brief and the engine', async () => {
    const f = fixture('en', '/app/library', { messages: await appMessagesFor('en') });
    const { LibraryJobCard } = f.load('app/veyrnox/_components/LibraryJobCard.js');
    const models = [{ id: 'ace-step-1.5', name: 'ACE-Step 1.5', kind: 'audio' }];
    const draw = (extra) => f.render(React.createElement(LibraryJobCard, { models, row: { ...serverRow({ job_id: id(1), state: 'succeeded', credits: 18, model_id: 'ace-step-1.5', has_asset: true, label: 'warm synth pop about a harbour at night', ...extra }, {}) } }));
    const html = draw({ music_title: 'Harbour Lights', music_model_name: 'Veyrnox Music Pro' });
    assert.match(html, />Harbour Lights</);
    assert.match(html, /Veyrnox Music Pro/);
    assert.doesNotMatch(html, /ACE-Step 1\.5|warm synth pop/);
    assert.match(draw({}), /warm synth pop/, 'a song not saved on Music stays as it was');
});
