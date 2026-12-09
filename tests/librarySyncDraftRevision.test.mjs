import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-role' });
const route = await import('../app/api/v1/library-sync/draft/route.js');
const { fetchLibrarySync, fetchLibraryFavourites, pushDraft, clearRemoteDraft, onDraftWriteResult, resetLibrarySyncOff } = await import('../app/veyrnox/_lib/librarySync.js');

const auth = '11111111-1111-4111-8111-111111111111';
const R1 = '2026-11-29T10:00:00.123456+00:00';
const R2 = '2026-11-29T11:00:00.654321+00:00';
const good = { v: 1, modelId: 'veo-3', prompt: 'a red fox', duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '' };
const other = { ...good, prompt: 'a blue fox' };
const savedFetch = globalThis.fetch;
const savedFlag = process.env.LIBRARY_SYNC_ENABLED;
const savedErr = console.error;
let calls;
test.beforeEach(() => { resetLibrarySyncOff(); calls = []; console.error = () => {}; process.env.LIBRARY_SYNC_ENABLED = 'true'; });
test.afterEach(() => {
    globalThis.fetch = savedFetch; console.error = savedErr;
    if (savedFlag === undefined) delete process.env.LIBRARY_SYNC_ENABLED; else process.env.LIBRARY_SYNC_ENABLED = savedFlag;
});

// ── Route ────────────────────────────────────────────────────────────────────
const req = (method, body) => new Request('https://veyrnox.test/api/v1/library-sync/draft', {
    method, headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': auth },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
function stub(reply) {
    globalThis.fetch = async (url, init) => {
        const name = new URL(url).pathname.split('/').pop();
        const args = JSON.parse(init.body);
        calls.push({ name, args });
        return reply(name, args);
    };
}

test('a body with base goes to the conditional functions and the new revision comes back', async () => {
    stub(() => Response.json({ ok: true, draft_updated_at: R2 }));
    const put = await route.PUT(req('PUT', { draft: good, base: R1 }));
    assert.equal(put.status, 200);
    assert.deepEqual(await put.json(), { ok: true, draft_updated_at: R2 });
    assert.equal((await route.PUT(req('PUT', { draft: good, base: null }))).status, 200);
    assert.equal((await route.DELETE(req('DELETE', { base: R1 }))).status, 200);
    assert.deepEqual(calls.map((c) => [c.name, c.args.p_base]), [['put_create_draft_if', R1], ['put_create_draft_if', null], ['clear_create_draft_if', R1]]);
    assert.equal(calls[0].args.p_auth_id, auth);
    assert.equal(calls[0].args.p_draft.prompt, 'a red fox');
});

test('a stale base answers 409 draft_conflict and names no newer revision', async () => {
    stub(() => Response.json({ ok: false, error: 'draft_conflict' }));
    for (const res of [await route.PUT(req('PUT', { draft: good, base: R1 })), await route.DELETE(req('DELETE', { base: R1 }))]) {
        assert.equal(res.status, 409);
        assert.deepEqual(await res.json(), { error: 'draft_conflict' });
    }
});

test('an older client that sends no base is unchanged', async () => {
    stub(() => Response.json({ ok: true }));
    assert.deepEqual(await (await route.PUT(req('PUT', { draft: good }))).json(), { ok: true });
    assert.equal((await route.DELETE(req('DELETE'))).status, 200);
    assert.deepEqual(calls.map((c) => c.name), ['put_create_draft', 'clear_create_draft']);
});

test('a malformed base is refused before any database call', async () => {
    stub(() => Response.json({ ok: true }));
    for (const base of [7, '', 'yesterday', '2026-13-45T10:00:00Z', {}, true]) {
        assert.equal((await route.PUT(req('PUT', { draft: good, base }))).status, 400, `put ${JSON.stringify(base)}`);
        assert.equal((await route.DELETE(req('DELETE', { base }))).status, 400, `delete ${JSON.stringify(base)}`);
    }
    for (const body of ['nonsense', '[]', '{}', JSON.stringify({ base: R1, extra: 1 })]) {
        assert.equal((await route.DELETE(req('DELETE', body))).status, 400, body);
    }
    assert.deepEqual(calls, []);
});

test('a missing function or any other database failure never becomes an unconditional write', async () => {
    for (const reply of [() => Response.json({ code: 'PGRST202' }, { status: 404 }), () => Response.json({ code: '57014' }, { status: 500 })]) {
        calls = [];
        stub(reply);
        assert.equal((await route.PUT(req('PUT', { draft: good, base: R1 }))).status, 502);
        assert.equal((await route.DELETE(req('DELETE', { base: R1 }))).status, 502);
        assert.deepEqual(calls.map((c) => c.name), ['put_create_draft_if', 'clear_create_draft_if']);
    }
});

// ── Web client ───────────────────────────────────────────────────────────────
const session = (id) => () => ({ user: { id } });
const conflict = () => Object.assign(new Error('draft_conflict'), { status: 409, code: 'draft_conflict' });
// A stand-in account: applies the same precondition the database does.
function account(draft = null, rev = null) {
    const state = { draft, rev, n: 0, sent: [], loseNext: false };
    state.fetcher = async (path, init) => {
        if (!init?.method) return { favourites: [], draft: state.draft, draft_updated_at: state.rev };
        const body = init.body ? JSON.parse(init.body) : {};
        state.sent.push({ method: init.method, ...body });
        const same = JSON.stringify(body.draft ?? null) === JSON.stringify(state.draft);
        const had = state.draft !== null;
        if ('base' in body && !same && state.rev !== null && body.base !== state.rev) throw conflict();
        if (!same) { state.draft = body.draft ?? null; state.rev = body.draft || had ? `rev-${++state.n}` : null; }
        if (state.loseNext) { state.loseNext = false; throw new Error('network'); }
        return { ok: true, draft_updated_at: state.rev };
    };
    state.elsewhere = (next) => { state.draft = next; state.rev = next ? `other-${++state.n}` : null; };
    return state;
}

test('writes carry the revision last read, then the one the save returned', async () => {
    const a = account(good, R1);
    await fetchLibrarySync(a.fetcher, session('u1'));
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), true);
    assert.equal(await clearRemoteDraft(a.fetcher, session('u1')), true);
    assert.deepEqual(a.sent.map((s) => s.base), [R1, 'rev-1']);
});

test('a newer account draft is kept: the stale save and the stale delete are refused, again and again', async () => {
    const a = account(good, R1);
    await fetchLibrarySync(a.fetcher, session('u1'));
    a.elsewhere({ ...good, prompt: 'from the phone' });
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), false);
    assert.equal(await pushDraft({ ...other, prompt: 'more typing' }, a.fetcher, session('u1')), false);
    assert.equal(await clearRemoteDraft(a.fetcher, session('u1')), false);
    assert.equal(a.draft.prompt, 'from the phone');
});

test('a stale write is reported as refused and a good one as accepted, once each, to the account that wrote', async () => {
    const a = account(null, null);
    await fetchLibrarySync(a.fetcher, session('u1'));
    const told = [];
    const stop = onDraftWriteResult((id, accepted) => told.push([id, accepted]));
    assert.equal(await pushDraft(good, a.fetcher, session('u1')), true);
    assert.deepEqual(told, [['u1', true]]);
    a.elsewhere({ ...good, prompt: 'from the other tab' }); // the other tab saved after our read
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), false);
    assert.deepEqual(told, [['u1', true], ['u1', false]]);
    stop();
    await pushDraft(other, a.fetcher, session('u1'));
    assert.deepEqual(told, [['u1', true], ['u1', false]], 'an unsubscribed listener is not called');
});

test('saves made while one is in flight wait for its revision instead of refusing themselves', async () => {
    const a = account();
    await fetchLibrarySync(a.fetcher, session('u1'));
    const results = await Promise.all([pushDraft(good, a.fetcher, session('u1')), pushDraft(other, a.fetcher, session('u1'))]);
    assert.deepEqual(results, [true, true]);
    assert.equal(a.draft.prompt, 'a blue fox');
});

test('a save whose answer was lost is recognised as our own and does not stop later saves', async () => {
    const a = account();
    await fetchLibrarySync(a.fetcher, session('u1'));
    a.loseNext = true;
    assert.equal(await pushDraft(good, a.fetcher, session('u1')), false);
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), true);
    assert.equal(a.draft.prompt, 'a blue fox');
});

test('a lost answer does not let a later draft from elsewhere be overwritten', async () => {
    const a = account();
    await fetchLibrarySync(a.fetcher, session('u1'));
    a.loseNext = true;
    await pushDraft(good, a.fetcher, session('u1'));
    a.elsewhere({ ...good, prompt: 'from the phone' });
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), false);
    assert.equal(a.draft.prompt, 'from the phone');
});

test('no revision is borrowed from another account, and none is sent when the server gave none', async () => {
    const a = account(good, R1);
    await fetchLibrarySync(a.fetcher, session('u1'));
    await pushDraft(other, a.fetcher, session('u2'));
    await fetchLibrarySync(async () => ({ favourites: [] }), session('u3'));
    await pushDraft(good, a.fetcher, session('u3'));
    assert.deepEqual(a.sent.map((s) => 'base' in s), [false, false]);
});

// A second reader of GET /library-sync that skips the revision would send stale or no revisions from then on.
test('the web client reads GET /library-sync in one place only', () => {
    const source = readFileSync(new URL('../app/veyrnox/_lib/librarySync.js', import.meta.url), 'utf8');
    assert.equal(source.match(/fetcher\('\/library-sync'[,)]/g).length, 1);
});

test('a queued write is dropped when the account changes before it runs', async () => {
    const a = account();
    let user = 'u1';
    const current = () => ({ user: { id: user } });
    await fetchLibrarySync(a.fetcher, current);
    const first = pushDraft(good, a.fetcher, current);
    const queued = pushDraft(other, a.fetcher, current);
    user = 'u2';
    assert.deepEqual(await Promise.all([first, queued]), [false, false]);
    assert.equal(a.sent.length, 0);
});

test('a draft write carries a time limit, so a hung one cannot block the next read', async () => {
    let signal;
    await pushDraft(good, async (path, init) => { signal = init.signal; return { ok: true }; }, session('u1'));
    assert.ok(signal instanceof AbortSignal);
});

test('a delete whose answer was lost does not stop later saves', async () => {
    const a = account(good, R1);
    await fetchLibrarySync(a.fetcher, session('u1'));
    a.loseNext = true;
    assert.equal(await clearRemoteDraft(a.fetcher, session('u1')), false);
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), true);
    assert.equal(a.draft.prompt, 'a blue fox');
});

test('an empty marker left by a delete reads as no draft, with its revision', async () => {
    const { GET } = await import('../app/api/v1/library-sync/route.js');
    stub(() => Response.json({ ok: true, favourites: [], draft: {}, draft_updated_at: R2 }));
    const body = await (await GET(req('GET'))).json();
    assert.equal(body.draft, null);
    assert.equal(body.draft_updated_at, R2);
});

test('the Library page reading favourites does not move the revision the draft was made from', async () => {
    const a = account(good, R1);
    await fetchLibrarySync(a.fetcher, session('u1'));
    a.elsewhere({ ...good, prompt: 'from the phone' });
    assert.equal((await fetchLibraryFavourites(a.fetcher, session('u1'))).kind, 'ok');
    assert.equal(await pushDraft(other, a.fetcher, session('u1')), false);
    assert.equal(a.draft.prompt, 'from the phone');
});
