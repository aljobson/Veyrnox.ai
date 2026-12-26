import { createPageReader, type Page } from '../src/lib/pageReader';
import { deferred } from './publishDepthTestHelpers';

type Row = { id: string; status?: string };
type P = Page<Row, number>;
const make = () => createPageReader<Row, number, P>((row) => row.id);
const ids = (shown: { rows: Row[] } | null) => shown?.rows.map((row) => row.id);
const pages = (all: string[][]) => jest.fn(async (cursor: number | null): Promise<P> => {
    const at = cursor ?? 0;
    return { rows: all[at].map((id) => ({ id })), next: at + 1 < all.length ? at + 1 : null };
});

test('pages are added below, and a repeated row is shown once', async () => {
    const reader = make(), read = pages([['a', 'b'], ['b', 'c']]);
    expect(await reader.reload(read)).toMatchObject({ hasMore: true });
    const more = await reader.more(read);
    expect(ids(more)).toEqual(['a', 'b', 'c']);
    expect(more?.hasMore).toBe(false);
    expect(await reader.more(read)).toBeNull();
});

test('a reload reads every page that was shown', async () => {
    const reader = make(), read = pages([['a'], ['b'], ['c']]);
    await reader.reload(read); await reader.more(read);
    expect(ids(await reader.reload(read))).toEqual(['a', 'b']);
});

test('other filters start again from the first page and never mix with the old rows', async () => {
    const reader = make(), old = pages([['a'], ['b'], ['c']]), wait = deferred<P>();
    const filtered = jest.fn((cursor: number | null) => (cursor === null ? wait.promise : Promise.resolve({ rows: [], next: null })));
    await reader.reload(old); await reader.more(old);
    const loading = reader.reload(filtered);
    expect(await reader.more(filtered)).toBeNull();
    expect(await reader.more(old)).toBeNull();
    wait.resolve({ rows: [{ id: 'x' }], next: null });
    expect(ids(await loading)).toEqual(['x']);
    expect(filtered.mock.calls).toEqual([[null]]);
});

test('a slow page cannot bring back rows a reload replaced', async () => {
    const reader = make(), slow = deferred<P>();
    let status = 'open';
    const read = jest.fn((cursor: number | null) => (cursor === null ? Promise.resolve({ rows: [{ id: 'a', status }], next: 1 }) : slow.promise));
    await reader.reload(read);
    const more = reader.more(read);
    status = 'resolved';
    const fresh = await reader.reload(read);
    slow.resolve({ rows: [{ id: 'b' }], next: null });
    expect(await more).toBeNull();
    expect(fresh?.rows).toEqual([{ id: 'a', status: 'resolved' }]);
});

test('reaching the end during a reload reads one page further, once', async () => {
    const reader = make(), read = pages([['a'], ['b'], ['c']]);
    await reader.reload(read);
    const reload = reader.reload(read), more = reader.more(read), again = reader.more(read);
    expect(await reload).toBeNull();
    expect(ids(await more)).toEqual(['a', 'b']);
    expect(await again).toBeNull();
});

test('a server that ignores the cursor ends the list', async () => {
    const reader = make(), read = jest.fn(async (): Promise<P> => ({ rows: [{ id: 'a' }], next: 1 }));
    await reader.reload(read);
    expect(await reader.more(read)).toMatchObject({ rows: [{ id: 'a' }], hasMore: false });
});

test('a failed read can be tried again, and an overtaken or cancelled one stays silent', async () => {
    const reader = make(), bad = deferred<P>();
    let fail = true;
    const read = jest.fn((cursor: number | null) => (cursor === null ? Promise.resolve({ rows: [{ id: 'a' }], next: 1 }) : fail ? Promise.reject(new Error('down')) : Promise.resolve({ rows: [{ id: 'b' }], next: null })));
    await reader.reload(read);
    await expect(reader.more(read)).rejects.toThrow('down');
    fail = false;
    expect(ids(await reader.more(read))).toEqual(['a', 'b']);
    const hung = reader.reload(() => bad.promise);
    reader.cancel();
    bad.reject(new Error('late'));
    expect(await hung).toBeNull();
});
