import type { EditorMediaError, EditorMediaResult } from './protocol';

/**
 * Who may use the phone's one media worker. The worker takes one job at a time and answers `busy` to a second one, so:
 * - an export holds the worker from before its fee until its end. Background reads stop, and they start again afterwards;
 * - a job which is still running when the export needs the worker is waited for, up to a limit.
 */
export const EDITOR_WORKER_WAIT_MS = 15_000;
const ASK_AGAIN_MS = 100;

let holds = 0, reading: AbortController | null = null;
const waiting = new Set<() => void>();
const wake = () => { const ready = [...waiting]; waiting.clear(); for (const next of ready) next(); };

/** Keeps background reads out until the returned function is called. Calling it twice does no harm. */
export function holdEditorWorker(): () => void {
    let held = true;
    holds += 1; reading?.abort();
    return () => { if (!held) return; held = false; holds -= 1; if (holds === 0) wake(); };
}

const workerTurn = (signal: AbortSignal) => new Promise<void>(resolve => {
    const done = () => { signal.removeEventListener('abort', done); waiting.delete(done); resolve(); };
    waiting.add(done); signal.addEventListener('abort', done, { once: true });
});

/** Runs one background read at a time. A read which an export stops is done again after the export. Gives null when `signal` stops it. */
export async function readInBackground<T>(read: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T | null> {
    while (!signal.aborted) {
        if (holds > 0 || reading) { await workerTurn(signal); continue; }
        const turn = new AbortController(), stop = () => turn.abort();
        reading = turn; signal.addEventListener('abort', stop, { once: true });
        try {
            const value = await read(turn.signal);
            if (!turn.signal.aborted) return value;
        } catch (error) { if (!turn.signal.aborted) throw error; }
        finally { signal.removeEventListener('abort', stop); reading = null; wake(); }
    }
    return null;
}

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms); signal?.addEventListener('abort', done, { once: true });
});

/** Asks again while the worker is busy. Every other answer is given at once, and so is `busy` when the time is over. */
export async function whenEditorWorkerIsFree<T>(ask: () => Promise<EditorMediaResult<T>>, signal?: AbortSignal,
    limitMs = EDITOR_WORKER_WAIT_MS): Promise<EditorMediaResult<T>> {
    const cancelled: EditorMediaError = { ok: false, code: 'cancelled' };
    for (let waited = 0; ; waited += ASK_AGAIN_MS) {
        if (signal?.aborted) return cancelled;
        // An abort requests native cancellation. The original promise and its artifact cleanup still own the worker.
        if (reading && holds) {
            if (waited >= limitMs) return { ok: false, code: 'busy' };
            await pause(ASK_AGAIN_MS, signal);
            continue;
        }
        const answer = await ask();
        if (answer.ok || answer.code !== 'busy' || waited >= limitMs) return answer;
        await pause(ASK_AGAIN_MS, signal);
    }
}
