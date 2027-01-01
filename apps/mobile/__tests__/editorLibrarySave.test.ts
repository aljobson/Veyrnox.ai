import { ApiError } from '../src/lib/api';
import { LIBRARY_SAVE_MAX_BYTES, libraryRefusal, saveExportToLibrary, type LibrarySaveDependencies } from '../src/lib/editorLibrarySave';

const ID = '22222222-2222-4222-8222-222222222222', SHA = 'ab'.repeat(32);
const reserved = { id: ID, state: 'quarantined', upload_url: 'https://storage.example/put', headers: { 'content-type': 'video/mp4' } };
const file = { id: 'vx-mp4-1', uri: 'file:///finished.mp4', size: 175_000_000, label: 'Seven scenes' };

function server(answers: Partial<Record<'reserve' | 'inspect', (n: number) => unknown>> = {}) {
    const calls: { path: string; key?: string; body?: unknown }[] = [];
    let reserves = 0, inspects = 0, keys = 0;
    const api = { request: jest.fn(async (path: string, init: RequestInit = {}) => {
        calls.push({ path, key: (init.headers as Record<string, string> | undefined)?.['Idempotency-Key'], body: init.body ? JSON.parse(String(init.body)) : undefined });
        return path.endsWith('/inspect') ? (answers.inspect ?? (() => ({ id: ID, state: 'stored' })))(++inspects) : (answers.reserve ?? (() => reserved))(++reserves);
    }) };
    const put = jest.fn(async (_url: string, _headers: Record<string, string>, _uri: string, onProgress: (n: number) => void) => { onProgress(0.5); });
    const dependencies: LibrarySaveDependencies = { hash: jest.fn(async () => SHA), put, newKey: () => `fresh-${++keys}` };
    const save = (over: Partial<Parameters<typeof saveExportToLibrary>[1]> = {}, progress: (n: number | null) => void = () => undefined, signal = new AbortController().signal) =>
        saveExportToLibrary(api as never, { ...file, rightsConfirmed: true, ...over }, { onProgress: progress, signal }, dependencies);
    return { calls, put, dependencies, save };
}
const refuse = (status: number, code: string) => () => { throw new ApiError(status, code); };

test('a large export is hashed, reserved with the rights, sent from disk, and done only once the server has stored it', async () => {
    const { calls, put, save } = server(), seen: (number | null)[] = [];

    await expect(save({}, value => seen.push(value))).resolves.toBe('saved');

    expect(calls).toEqual([
        { path: '/api/v1/library/editor-renders', key: 'phone-save-vx-mp4-1', body: { label: 'Seven scenes', sha256: SHA, size_bytes: 175_000_000, rights_confirmed: true } },
        { path: `/api/v1/library/editor-renders/${ID}/inspect`, key: undefined, body: undefined },
    ]);
    expect(put).toHaveBeenCalledWith(reserved.upload_url, reserved.headers, file.uri, expect.any(Function), expect.any(AbortSignal));
    // No number while the file is read and checked, the share of bytes sent in between.
    expect(seen).toEqual([null, 0, 0.5, null]);
});

test("the request passes the server's own checks of a save request", async () => {
    const { readJson, exactKeys, idempotencyKey } = require('../../../packages/security/input.js');
    const checked: unknown[] = [], api = { request: async (path: string, init: RequestInit) => {
        if (path.endsWith('/inspect')) return { id: ID, state: 'stored' };
        const headers = new Map(Object.entries(init.headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
        let bytes: Uint8Array | undefined = new TextEncoder().encode(String(init.body));
        const reader = { read: async () => { const value = bytes; bytes = undefined; return value ? { done: false, value } : { done: true }; }, releaseLock: () => undefined };
        const request = { headers: { get: (name: string) => headers.get(name) ?? null }, body: { getReader: () => reader } };
        const body = await readJson(request, 4096); exactKeys(body, ['label', 'sha256', 'size_bytes', 'rights_confirmed']);
        checked.push(body, idempotencyKey(request));
        return reserved;
    } };
    const { dependencies } = server();
    await expect(saveExportToLibrary(api as never, { ...file, rightsConfirmed: true }, { onProgress: () => undefined, signal: new AbortController().signal }, dependencies)).resolves.toBe('saved');
    expect(checked).toEqual([{ label: 'Seven scenes', sha256: SHA, size_bytes: 175_000_000, rights_confirmed: true }, 'phone-save-vx-mp4-1']);
});

test('nothing is sent without the rights, and nothing over the limit is started', async () => {
    for (const [over, answer] of [[{ rightsConfirmed: false }, 'failed'], [{ size: LIBRARY_SAVE_MAX_BYTES + 1 }, 'too-large']] as const) {
        const { calls, dependencies, save } = server();
        await expect(save(over)).resolves.toBe(answer);
        expect(calls).toEqual([]);
        expect(dependencies.hash).not.toHaveBeenCalled();
    }
});

test('a file the server already has is not sent twice', async () => {
    const { put, save } = server({ reserve: () => ({ id: ID, state: 'stored' }) });
    await expect(save()).resolves.toBe('saved');
    expect(put).not.toHaveBeenCalled();

    const again = server();
    again.put.mockRejectedValue(new ApiError(412, 'upload_failed'));
    await expect(again.save()).resolves.toBe('saved');
});

test('a save whose upload window closed starts once more under a new key', async () => {
    const { calls, save } = server({ reserve: n => { if (n === 1) throw new ApiError(409, 'UPLOAD_CLOSED'); return reserved; } });
    await expect(save({ id: 'late-1' })).resolves.toBe('saved');
    expect(calls.map(call => call.key)).toEqual(['phone-save-late-1', 'phone-save-fresh-1', undefined]);

    const closed = server({ reserve: refuse(409, 'UPLOAD_CLOSED') });
    await expect(closed.save({ id: 'late-2' })).resolves.toBe('failed');
    expect(closed.calls).toHaveLength(2);
});

test('further tries after the window closed go on with that one new save, so they never fill the Library', async () => {
    const { calls, put, save } = server({ reserve: n => { if (n === 1) throw new ApiError(409, 'UPLOAD_CLOSED'); return reserved; } });
    put.mockRejectedValueOnce(new ApiError(0, 'upload_failed')).mockRejectedValueOnce(new ApiError(0, 'upload_failed'));
    for (const result of ['offline', 'offline', 'saved']) await expect(save({ id: 'late-3' })).resolves.toBe(result);
    expect(calls.map(call => call.key)).toEqual(['phone-save-late-3', 'phone-save-fresh-1', 'phone-save-fresh-1', 'phone-save-fresh-1', undefined]);
});

test('a file the server would turn away is known before anything is sent', () => {
    expect(libraryRefusal({ size: 1, videoCodec: 'avc1' })).toBeNull();
    expect(libraryRefusal({ size: 1, videoCodec: 'hvc1' })).toBe('codec');
    expect(libraryRefusal({ size: LIBRARY_SAVE_MAX_BYTES + 1, videoCodec: 'avc1' })).toBe('too-large');
});

test('trying the same file again continues the same save, so it is counted once', async () => {
    const { calls, put, save } = server();
    put.mockRejectedValueOnce(new ApiError(0, 'upload_failed'));
    await expect(save()).resolves.toBe('offline');
    await expect(save()).resolves.toBe('saved');
    expect(calls.map(call => call.key)).toEqual(['phone-save-vx-mp4-1', 'phone-save-vx-mp4-1', undefined]);
});

test('a finished upload whose check did not finish is only checked again', async () => {
    const { calls, put, dependencies, save } = server({ inspect: n => n === 1 ? refuse(503, 'STORAGE_UNAVAILABLE')() : { id: ID, state: 'stored' } });
    await expect(save({ id: 'vx-mp4-recheck' })).resolves.toBe('failed');
    await expect(save({ id: 'vx-mp4-recheck' })).resolves.toBe('saved');
    expect(calls.map(call => call.path.split('/').at(-1))).toEqual(['editor-renders', 'inspect', 'inspect']);
    expect(put).toHaveBeenCalledTimes(1);
    expect(dependencies.hash).toHaveBeenCalledTimes(1);
});

test.each([[404, 'NOT_FOUND'], [409, 'UPLOAD_INCOMPLETE']])('an upload that the server no longer has whole (%s) is sent again', async (status, code) => {
    const { put, save } = server({ inspect: n => n === 1 ? refuse(503, 'STORAGE_UNAVAILABLE')() : n === 2 ? refuse(status, code)() : { id: ID, state: 'stored' } });
    await expect(save({ id: `vx-mp4-gone-${status}` })).resolves.toBe('failed');
    await expect(save({ id: `vx-mp4-gone-${status}` })).resolves.toBe('saved');
    expect(put).toHaveBeenCalledTimes(2);
});

test('an upload that arrived damaged can be sent again under a new save', async () => {
    const { put, calls, save } = server({ reserve: n => n === 2 ? refuse(409, 'UPLOAD_CLOSED')() : reserved,
        inspect: n => n === 1 ? refuse(400, 'RENDER_MISMATCH')() : { id: ID, state: 'stored' } });
    await expect(save({ id: 'vx-mp4-damaged' })).resolves.toBe('failed');
    await expect(save({ id: 'vx-mp4-damaged' })).resolves.toBe('saved');
    expect(put).toHaveBeenCalledTimes(2);
    expect(calls.filter(call => call.key).map(call => call.key).at(-1)).not.toBe('phone-save-vx-mp4-damaged');
});

test('each refusal has its own answer', async () => {
    await expect(server({ reserve: refuse(429, 'RATE_LIMITED') }).save()).resolves.toBe('full');
    await expect(server({ reserve: refuse(0, 'network') }).save()).resolves.toBe('offline');
    await expect(server({ reserve: refuse(503, 'STORAGE_UNAVAILABLE') }).save()).resolves.toBe('failed');
    await expect(server({ reserve: () => ({ id: 'nope', state: 'quarantined' }) }).save()).resolves.toBe('failed');
    await expect(server({ reserve: () => ({ ...reserved, upload_url: 'http://storage.example/put' }) }).save()).resolves.toBe('failed');
    await expect(server({ inspect: () => ({ id: ID, state: 'quarantined' }) }).save({ id: 'vx-mp4-unstored' })).resolves.toBe('failed');
    await expect(server({ inspect: refuse(429, 'RATE_LIMITED') }).save({ id: 'vx-mp4-busy' })).resolves.toBe('failed');
    const lost = server(); lost.put.mockRejectedValue(new ApiError(0, 'upload_failed'));
    await expect(lost.save({ id: 'vx-mp4-lost' })).resolves.toBe('offline');
});

test('a file that cannot be read is a failure, not a crash', async () => {
    const { dependencies, calls, save } = server();
    (dependencies.hash as jest.Mock).mockRejectedValue(new Error('unreadable'));
    await expect(save()).resolves.toBe('failed');
    expect(calls).toEqual([]);
});

test('stopping it says so and asks the server for nothing more', async () => {
    const stop = new AbortController(), { calls, put, save } = server();
    put.mockImplementation(async () => { stop.abort(); throw new ApiError(0, 'upload_cancelled'); });
    await expect(save({}, undefined, stop.signal)).resolves.toBe('cancelled');
    expect(calls).toHaveLength(1);
});

test('stopping it while a long file is read does not wait for the reading to end', async () => {
    const stop = new AbortController(), { calls, dependencies, save } = server();
    (dependencies.hash as jest.Mock).mockReturnValue(new Promise(() => undefined));
    const saving = save({}, undefined, stop.signal); stop.abort();
    await expect(saving).resolves.toBe('cancelled');
    expect(calls).toEqual([]);
});

test('a long or odd project name still makes a label the server takes', async () => {
    const { calls, save } = server();
    await save({ label: `  ${'a'.repeat(200)}\n\u0007  ` });
    const label = (calls[0].body as { label: string }).label;
    expect(label).toBe('a'.repeat(160));
    const blank = server(); await blank.save({ label: ' \n ' });
    expect((blank.calls[0].body as { label: string }).label.length).toBeGreaterThan(0);
});
