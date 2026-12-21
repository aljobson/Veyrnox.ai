import test from 'node:test';
import assert from 'node:assert/strict';
const { fetchLibraryFavourites, fetchLibrarySync, pushDraft, pushFavourite, resetLibrarySyncOff } = await import('../app/veyrnox/_lib/librarySync.js');

const session = () => ({ user: { id: '11111111-1111-4111-8111-111111111111' } });
const off = () => Object.assign(new Error('not_found'), { status: 404, code: 'not_found' });
const good = { v: 1, modelId: 'veo-3', prompt: 'a red fox', duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '' };
test.beforeEach(resetLibrarySyncOff);

test('a switched-off server is asked once, then not again until the page reloads', async () => {
    let asked = 0;
    const fetcher = async () => { asked += 1; throw off(); };
    assert.deepEqual(await fetchLibraryFavourites(fetcher, session), { kind: 'unavailable' });
    assert.equal(asked, 1);
    assert.deepEqual(await fetchLibraryFavourites(fetcher, session), { kind: 'unavailable' });
    assert.deepEqual(await fetchLibrarySync(fetcher, session), { kind: 'unavailable', off: true });
    assert.equal(asked, 1, 'later reads make no request');
    assert.equal(await pushDraft(good, fetcher, session), false);
    assert.equal(asked, 1, 'draft writes make no request either');
});

test('other failures are not remembered as "off"', async () => {
    let asked = 0;
    const fetcher = async () => { asked += 1; throw Object.assign(new Error('x'), { status: 502, code: 'library_sync_unavailable' }); };
    await fetchLibraryFavourites(fetcher, session);
    await fetchLibraryFavourites(fetcher, session);
    assert.equal(asked, 2);
});

test('a working server is read every time', async () => {
    let asked = 0;
    const fetcher = async () => { asked += 1; return { favourites: [], draft: null, draft_updated_at: null }; };
    await fetchLibraryFavourites(fetcher, session);
    await fetchLibraryFavourites(fetcher, session);
    assert.equal(asked, 2);
});

test('G-4: a page the server marked as sync-off asks nothing at all', async () => {
    let asked = 0;
    const fetcher = async () => { asked += 1; return { favourites: [], draft: null, draft_updated_at: null }; };
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelector: (selector) => (selector === '[data-library-sync="off"]' ? {} : null) } });
    try {
        assert.deepEqual(await fetchLibraryFavourites(fetcher, session), { kind: 'unavailable' });
        assert.deepEqual(await fetchLibrarySync(fetcher, session), { kind: 'unavailable', off: true });
        assert.equal(await pushDraft(good, fetcher, session), false);
        assert.equal(await pushFavourite('11111111-1111-4111-8111-111111111111', true, fetcher, session), false);
        assert.equal(asked, 0);
    } finally {
        if (previous) Object.defineProperty(globalThis, 'document', previous); else delete globalThis.document;
    }
    assert.deepEqual(await fetchLibraryFavourites(fetcher, session), { kind: 'ok', favourites: [] }, 'a page without the mark still asks');
    assert.equal(asked, 1);
});

test('G-4: the app template states the server switch on every app page', async () => {
    const { readFileSync } = await import('node:fs');
    const template = readFileSync(new URL('../app/veyrnox/app/template.js', import.meta.url), 'utf8');
    assert.match(template, /import \{ librarySyncEnabled \} from '\.\.\/\.\.\/\.\.\/lib\/librarySync\.js';/);
    assert.match(template, /data-library-sync=\{librarySyncEnabled\(\) \? 'on' : 'off'\}/);
});
