import { EDITOR_WORKER_WAIT_MS, holdEditorWorker, readInBackground, whenEditorWorkerIsFree } from '../src/lib/editorMedia/turns';

const busy = { ok: false as const, code: 'busy' as const };
const read = (log: string[], name: string, ms: number) => (signal: AbortSignal) => new Promise<string>(resolve => {
    log.push(`${name} starts`);
    const done = () => { clearTimeout(timer); log.push(`${name} ${signal.aborted ? 'stopped' : 'done'}`); resolve(name); };
    const timer = setTimeout(done, ms); signal.addEventListener('abort', done, { once: true });
});
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('two exports at the same time: reads start again after the last one, and letting go twice counts once', async () => {
    const log: string[] = [], first = holdEditorWorker(), second = holdEditorWorker();
    const result = readInBackground(read(log, 'a', 10), new AbortController().signal);
    first(); first(); await jest.advanceTimersByTimeAsync(50);
    expect(log).toEqual([]);
    second(); await jest.advanceTimersByTimeAsync(50);
    await expect(result).resolves.toBe('a'); expect(log).toEqual(['a starts', 'a done']);
});

test('background reads go one after the other', async () => {
    const log: string[] = [], old = new AbortController(), signal = new AbortController().signal;
    const a = readInBackground(read(log, 'a', 100), old.signal), b = readInBackground(read(log, 'b', 10), signal);
    await jest.advanceTimersByTimeAsync(20); old.abort(); await jest.advanceTimersByTimeAsync(20);
    await expect(a).resolves.toBeNull(); await expect(b).resolves.toBe('b');
    expect(log).toEqual(['a starts', 'a stopped', 'b starts', 'b done']);
});

test('a read which is no longer wanted ends while it waits, and a failed read leaves the turn free', async () => {
    const letGo = holdEditorWorker(), controller = new AbortController(), log: string[] = [], signal = new AbortController().signal;
    const waiting = readInBackground(read(log, 'a', 10), controller.signal);
    controller.abort(); await expect(waiting).resolves.toBeNull(); letGo();
    await expect(readInBackground(async () => { throw Error('no file'); }, signal)).rejects.toThrow('no file');
    const next = readInBackground(read(log, 'b', 10), signal); await jest.advanceTimersByTimeAsync(10);
    await expect(next).resolves.toBe('b'); expect(log).toEqual(['b starts', 'b done']);
});

test('the wait for the worker has a limit, and only `busy` is asked again', async () => {
    const never = jest.fn(async () => busy), ends = whenEditorWorkerIsFree(never);
    let settled = false; void ends.then(() => { settled = true; });
    await jest.advanceTimersByTimeAsync(EDITOR_WORKER_WAIT_MS - 200); expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(400); await expect(ends).resolves.toEqual(busy);
    const broken = jest.fn(async () => ({ ok: false as const, code: 'corrupt-media' as const }));
    await expect(whenEditorWorkerIsFree(broken)).resolves.toEqual({ ok: false, code: 'corrupt-media' }); expect(broken).toHaveBeenCalledTimes(1);
});

test('Cancel ends the wait at once and asks no more', async () => {
    const controller = new AbortController(), ask = jest.fn(async () => busy), ends = whenEditorWorkerIsFree(ask, controller.signal);
    await jest.advanceTimersByTimeAsync(150); const asked = ask.mock.calls.length; controller.abort();
    await expect(ends).resolves.toEqual({ ok: false, code: 'cancelled' }); await jest.advanceTimersByTimeAsync(1_000);
    expect(ask).toHaveBeenCalledTimes(asked);
});
