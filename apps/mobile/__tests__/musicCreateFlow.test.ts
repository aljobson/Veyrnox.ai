import { ApiError, type ApiClient } from '../src/lib/api';
import { markOffline, markOnline, resetNetworkState } from '../src/lib/networkState';
import { createMusicCreateFlow } from '../src/lib/music/createFlow';
import { createGenerationTracker } from '../src/lib/music/queue';
import { createGenerationAttempts } from '../src/lib/music/attempts';
import { MUSIC_KEY_SCALES, MUSIC_TIME_SIGNATURES } from '../src/lib/music/shared';
import { crunDraft, crunEntitlements, custom, draft, draftConflict, entitlements, generation, input, quote, view } from './fixtures/musicCreate';
const deferred = () => { let resolve!: (value: any) => void; const promise = new Promise<any>(r => { resolve = r; }); return { promise, resolve }; };
let request: jest.Mock, flow: ReturnType<typeof createMusicCreateFlow>;
function makeFlow() {
    const api = { request } as unknown as ApiClient;
    return createMusicCreateFlow(api, createGenerationTracker({ api, subscribeAppState: () => () => {}, setTimer: () => () => {} }), jest.fn(() => 'key-12345678'));
}
beforeEach(async () => {
    request = jest.fn(async (path, init) => {
        if (path.endsWith('/entitlements')) return entitlements;
        if (path.endsWith('/drafts/custom')) return { draft: init ? { ...draft, ...JSON.parse(init.body), revision: JSON.parse(init.body).revision + 1 } : draft };
        if (path.endsWith('/generation-quotes')) return JSON.parse(init.body).mode === 'custom' ? { ...quote, mode: 'custom', model_id: custom.model_id } : quote;
        if (path.endsWith('/generations')) return generation;
        return view;
    });
    flow = makeFlow(); await flow.load(); flow.edit(input);
});
afterEach(() => flow.dispose());
const customFlow = async () => { flow.edit({ mode: 'custom' }); await flow.loadDraft(); flow.edit(custom, true); };
const longEntitlements = { ...entitlements, models: entitlements.models.map(model => ({ ...model, controls: {
    ...model.controls, duration_seconds: { ...model.controls.duration_seconds, max: 135 }, duration_price_block_seconds: 60,
} })) };
const reviewLongCustom = async () => {
    request.mockResolvedValueOnce(longEntitlements); await flow.refreshEntitlements();
    await customFlow(); flow.edit({ duration: 135, styles: 'Warm strings' }); await flow.review();
    expect(flow.attempts.snapshot()).toMatchObject({ phase: 'UNSUBMITTED', input: { duration: 135 } });
};
test('simple advanced controls use the exact capability-gated wire body', async () => {
    const premium = entitlements.models[1];
    flow.edit({ ...input, model_id: premium.id, variety: 73, styleInfluence: 24, excludeStyles: '  brass, choir  ',
        bpm: '96', keyScale: MUSIC_KEY_SCALES[19], timeSignature: MUSIC_TIME_SIGNATURES[2].value });
    request.mockResolvedValueOnce({ ...quote, model_id: premium.id });
    await flow.review();
    const call = request.mock.calls.find(([path]) => path.endsWith('/generation-quotes'))!;
    expect(JSON.parse(call[1].body)).toEqual({
        mode: 'simple', prompt: input.prompt, title: input.title, instrumental: true, model_id: premium.id, duration_seconds: input.duration,
        variety: 73, style_influence: 24, exclude_styles: 'brass, choir', bpm: 96,
        key_scale: MUSIC_KEY_SCALES[19], time_signature: '6',
    });
    expect(flow.attempts.snapshot()?.input).toMatchObject({ variety: 73, styleInfluence: 24, excludeStyles: 'brass, choir',
        bpm: '96', keyScale: MUSIC_KEY_SCALES[19], timeSignature: '6' });
});
test('blank and unsupported advanced controls have exact null-or-absent wire shapes', async () => {
    const premium = entitlements.models[1];
    flow.edit({ ...input, model_id: premium.id, excludeStyles: '   ' });
    request.mockResolvedValueOnce({ ...quote, model_id: premium.id }); await flow.review();
    expect(JSON.parse(request.mock.calls.find(([path]) => path.endsWith('/generation-quotes'))![1].body)).toEqual({
        mode: 'simple', prompt: input.prompt, title: input.title, instrumental: true, model_id: premium.id, duration_seconds: input.duration,
        variety: 50, style_influence: 0, exclude_styles: null, bpm: null, key_scale: null, time_signature: null,
    });
    flow.edit({ model_id: input.model_id, variety: 99, styleInfluence: 88, excludeStyles: 'x'.repeat(501), bpm: '999', keyScale: 'H Major', timeSignature: '5' });
    request.mockClear(); await flow.review();
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
        mode: 'simple', prompt: input.prompt, title: input.title, instrumental: true, model_id: input.model_id, duration_seconds: input.duration,
    });
});
test.each(['39', '221', '96.5', 'words'])('invalid premium BPM %s blocks before a request', async bpm => {
    flow.edit({ model_id: entitlements.models[1].id, bpm }); request.mockClear(); await flow.review();
    expect(flow.snapshot().error).toBe('bpm_invalid'); expect(request).not.toHaveBeenCalled();
});
test.each(['UNSUBMITTED', 'AMBIGUOUS'] as const)('capability refresh invalidates only %s advanced quote when safe', async phase => {
    const premium = entitlements.models[1];
    flow.edit({ ...input, model_id: premium.id, variety: 71, styleInfluence: 29, bpm: '104', keyScale: 'A Minor', timeSignature: '3' });
    request.mockResolvedValueOnce({ ...quote, model_id: premium.id }); await flow.review();
    if (phase === 'AMBIGUOUS') { request.mockRejectedValueOnce(new ApiError(0, 'network')); await flow.confirm(); }
    const pending = flow.attempts.snapshot();
    const changed = { ...entitlements, models: entitlements.models.map(model => model.id === premium.id
        ? { ...model, controls: { ...model.controls, tempo_key_meter: false } } : model) };
    request.mockResolvedValueOnce(changed); await flow.refreshEntitlements();
    expect(flow.snapshot().input).toMatchObject({ variety: 71, styleInfluence: 29, bpm: '104', keyScale: 'A Minor', timeSignature: '3' });
    expect(flow.attempts.snapshot()).toBe(phase === 'UNSUBMITTED' ? null : pending);
    if (phase === 'AMBIGUOUS') {
        flow.edit({ variety: 1, styleInfluence: 2, bpm: '', keyScale: '', timeSignature: '' });
        await flow.confirm();
        const sends = request.mock.calls.filter(([path]) => path.endsWith('/generations'));
        expect(sends.map(([, init]) => JSON.parse(init.body))).toEqual(Array(2).fill({ quote_id: pending!.quote.quote_id, idempotency_key: pending!.key }));
        expect(flow.tracker.snapshot().entries[0].input).toMatchObject({ variety: 71, styleInfluence: 29, bpm: '104', keyScale: 'A Minor', timeSignature: '3' });
    }
});
test.each(['UNSUBMITTED', 'AMBIGUOUS'] as const)('refresh clamps duration and preserves form fields with an %s quote', async phase => {
    await reviewLongCustom();
    if (phase === 'AMBIGUOUS') {
        request.mockRejectedValueOnce(new ApiError(503, 'pair_acceptance_unknown')); await flow.confirm();
    }
    const before = flow.snapshot(), pending = flow.attempts.snapshot();
    expect(pending?.phase).toBe(phase);
    request.mockResolvedValueOnce(entitlements); await flow.refreshEntitlements();
    expect(flow.snapshot()).toEqual({ ...before, entitlements, input: { ...before.input, duration: 60 } });
    expect(flow.attempts.snapshot()).toBe(phase === 'UNSUBMITTED' ? null : pending);
    if (phase === 'AMBIGUOUS') {
        await flow.confirm();
        const sends = request.mock.calls.filter(([path]) => path.endsWith('/generations'));
        expect(sends.map(([, init]) => JSON.parse(init.body))).toEqual(Array(2).fill({ quote_id: pending!.quote.quote_id, idempotency_key: pending!.key }));
        expect(flow.tracker.snapshot().entries[0].input).toEqual(pending!.input);
    }
});
test('a refresh during submission preserves the attempt and acknowledgement updates only the latest entitlement balance', async () => {
    await reviewLongCustom();
    const wait = deferred(); request.mockImplementationOnce(() => wait.promise);
    const confirming = flow.confirm(), pending = flow.attempts.snapshot();
    expect(pending).toMatchObject({ phase: 'AMBIGUOUS', input: { duration: 135 } });
    expect(flow.snapshot().busy).toBe(true);
    const before = flow.snapshot();
    request.mockResolvedValueOnce(entitlements); await flow.refreshEntitlements();
    expect(flow.attempts.snapshot()).toBe(pending);
    expect(flow.snapshot()).toEqual({ ...before, entitlements, input: { ...before.input, duration: 60 } });
    const refreshed = flow.snapshot();
    wait.resolve(generation); await confirming;
    expect(flow.snapshot()).toEqual({ ...refreshed, busy: false, entitlements: { ...entitlements, balance: generation.balance_after },
        input: { ...refreshed.input, prompt: '', title: '', lyrics: '', styles: '', excludeStyles: '' } });
    expect(flow.snapshot().entitlements?.models.find(model => model.id === custom.model_id)?.controls).toMatchObject({ duration_seconds: { max: 60 } });
    expect(flow.snapshot().entitlements?.models.find(model => model.id === custom.model_id)?.controls).not.toHaveProperty('duration_price_block_seconds');
    expect(flow.attempts.snapshot()).toBeNull();
    expect(flow.tracker.snapshot().entries).toHaveLength(1);
    expect(flow.tracker.snapshot().entries[0].input).toEqual(pending!.input);
    expect(request.mock.calls.filter(([path]) => path.endsWith('/generations'))).toHaveLength(1);
});
test('custom saves then quotes with returned revision and immutable input', async () => {
    await customFlow(); flow.edit({ variety: 99, styleInfluence: 88, excludeStyles: 'choir', bpm: '120', keyScale: 'C Major', timeSignature: '4' }); await flow.review();
    const calls = request.mock.calls.filter(([path]) => path.endsWith('/drafts/custom') || path.endsWith('/generation-quotes'));
    expect(calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'PUT', 'POST']);
    expect(JSON.parse(calls[2][1].body)).toEqual({ mode: 'custom', draft_revision: 1, instrumental: false, rights_confirmed: true, duration_seconds: 30 });
    await flow.confirm(); expect(flow.tracker.snapshot().entries[0].input.lyrics).toBe(custom.lyrics);
    flow.edit({ lyrics: 'shared draft changed' }); expect(flow.tracker.snapshot().entries[0].input.lyrics).toBe(custom.lyrics);
});
test('editing during a save preserves text and uses the saved revision on the next review', async () => {
    await customFlow(); const wait = deferred(); request.mockImplementationOnce(() => wait.promise);
    const old = flow.review();
    const edits = { lyrics: 'New lyrics while saving', title: 'New title', styles: 'New styles' };
    flow.edit(edits);
    wait.resolve({ draft: { ...draft, ...custom, revision: 1 } }); await old;
    expect(flow.snapshot().draft?.revision).toBe(1);
    expect(flow.snapshot().input).toMatchObject(edits);
    expect(flow.attempts.snapshot()).toBeNull();
    expect(request.mock.calls.filter(([p]) => p.endsWith('/generation-quotes'))).toHaveLength(0);
    request.mockImplementationOnce(async (_path, init) => {
        const saved = JSON.parse(init.body);
        if (saved.revision !== 1) throw draftConflict({ ...draft, revision: 1 });
        return { draft: { ...draft, ...saved, revision: 2 } };
    });
    await flow.review();
    const puts = request.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(puts[1][1].body)).toMatchObject({ revision: 1, ...edits });
    const quotes = request.mock.calls.filter(([p]) => p.endsWith('/generation-quotes'));
    expect(quotes).toHaveLength(1);
    expect(JSON.parse(quotes[0][1].body).draft_revision).toBe(2);
    expect(flow.snapshot().error).toBeNull();
    expect(flow.attempts.snapshot()?.input).toMatchObject(edits);
});
test.each(['edit', 'mode', 'newer', 'account'])('delayed custom save discarded after %s', async action => {
    await customFlow(); const wait = deferred(); request.mockImplementationOnce(() => wait.promise);
    const old = flow.review();
    if (action === 'edit') flow.edit({ lyrics: 'changed' });
    if (action === 'mode') flow.edit({ mode: 'simple' });
    if (action === 'account') flow.dispose();
    if (action === 'newer') await flow.review();
    const before = request.mock.calls.filter(([p]) => p.endsWith('/generation-quotes')).length;
    wait.resolve({ draft: { ...draft, ...custom, revision: 1 } }); await old;
    expect(request.mock.calls.filter(([p]) => p.endsWith('/generation-quotes'))).toHaveLength(before);
    if (action !== 'newer') expect(flow.attempts.snapshot()).toBeNull();
});
test.each(['edit', 'mode', 'newer', 'account'])('delayed quote discarded after %s', async action => {
    const wait = deferred(); request.mockImplementationOnce(() => wait.promise); const old = flow.review();
    if (action === 'edit') flow.edit({ prompt: 'changed' });
    if (action === 'mode') flow.edit({ mode: 'custom' });
    if (action === 'account') flow.dispose();
    if (action === 'newer') { request.mockResolvedValueOnce({ ...quote, quote_id: 'new' }); await flow.review(); }
    wait.resolve(quote); await old;
    expect(flow.attempts.snapshot()?.quote.quote_id ?? null).toBe(action === 'newer' ? 'new' : null);
});
test('server conflict is explicit; keep mine saves using server revision', async () => {
    await customFlow(); const server = { ...draft, revision: 7, lyrics: 'server words' };
    request.mockRejectedValueOnce(draftConflict(server));
    await flow.review(); expect(flow.snapshot().conflict).toEqual(server); expect(flow.attempts.snapshot()).toBeNull();
    flow.keepMine(); await flow.review();
    const puts = request.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(puts[1][1].body)).toMatchObject({ revision: 7, lyrics: custom.lyrics });
});
test('use server version replaces editor and requires a new review', async () => {
    await customFlow(); request.mockRejectedValueOnce(draftConflict({ ...draft, revision: 8, lyrics: 'server' }));
    await flow.review(); flow.useServer(); expect(flow.snapshot().input.lyrics).toBe('server'); expect(flow.attempts.snapshot()).toBeNull();
});
test('locked model blocks both real flow entry points without requests', async () => {
    flow.dispose(); request.mockResolvedValueOnce({ ...entitlements, models: entitlements.models.map(m => ({ ...m, available: false })) });
    flow = makeFlow(); await flow.load(); flow.edit({ ...input, model_id: custom.model_id }); request.mockClear();
    await flow.review(); await flow.confirm(); expect(request).not.toHaveBeenCalled();
});
test('off is a circuit breaker for review, confirm, draft and probe', async () => {
    request.mockRejectedValueOnce(new ApiError(404, 'music_unavailable')); await flow.review();
    expect(flow.snapshot().status).toBe('off'); request.mockClear();
    await flow.load(); await flow.review(); await flow.confirm(); await flow.loadDraft(); expect(request).not.toHaveBeenCalled();
});
test('tracker off propagates to flow', () => { flow.tracker.off(); expect(flow.snapshot().status).toBe('off'); });
test('concurrency maps local limit and server rejection to the same reason', async () => {
    await flow.review(); request.mockRejectedValueOnce(new ApiError(409, 'concurrency_limit')); await flow.confirm();
    expect(flow.snapshot().error).toBe('no_slot'); expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED');
    for (let i = 0; i < 4; i++) flow.tracker.add({ ...generation, generation_id: String(i) }, input);
    request.mockClear(); await flow.confirm(); expect(request).not.toHaveBeenCalled(); expect(flow.snapshot().error).toBe('no_slot');
});
test('ambiguous noncommit recovery after expiry clears attempt on definitive rejection', async () => {
    jest.useFakeTimers(); const soon = { ...quote, expires_at: new Date(Date.now() + 1000).toISOString() };
    request.mockResolvedValueOnce(soon); await flow.review(); request.mockRejectedValueOnce(new ApiError(0, 'network')); await flow.confirm();
    const key = flow.attempts.snapshot()!.key; jest.advanceTimersByTime(2000);
    request.mockRejectedValueOnce(new ApiError(409, 'quote_expired')); await flow.confirm();
    expect(flow.attempts.snapshot()).toBeNull();
    const confirms = request.mock.calls.filter(([path]) => path.endsWith('/generations'));
    expect(confirms.map(([, init]) => JSON.parse(init.body).idempotency_key)).toEqual([key, key]);
    await flow.review(); expect(flow.attempts.snapshot()).not.toBeNull(); jest.useRealTimers();
});
test('same key across network, 503, 429; single inflight request; success clears', async () => {
    const api = { request } as unknown as ApiClient, mint = jest.fn().mockReturnValueOnce('first-key').mockReturnValue('second-key');
    const attempts = createGenerationAttempts(api, mint); attempts.prepare(quote, input);
    for (const error of [new ApiError(0, 'network'), new ApiError(503, 'pair_acceptance_unknown'), new ApiError(429, 'rate_limited')]) {
        request.mockRejectedValueOnce(error); await expect(attempts.confirm(quote)).rejects.toBe(error);
    }
    const wait = deferred(); request.mockImplementationOnce(() => wait.promise);
    const one = attempts.confirm(quote), two = attempts.confirm(quote); expect(two).toBe(one);
    wait.resolve({ ...generation, idempotent: true }); await one;
    expect(attempts.snapshot()).toBeNull();
    expect(request.mock.calls.filter(([p]) => p.endsWith('/generations')).map(([, init]) => JSON.parse(init.body).idempotency_key)).toEqual(Array(4).fill('first-key'));
    attempts.prepare({ ...quote, quote_id: 'different' }, input); expect(attempts.snapshot()?.key).toBe('second-key');
    attempts.reset(); expect(attempts.snapshot()).toBeNull();
});
test('replay acknowledgement has one tracker row and one charge in a counting server', async () => {
    let charges = 0; const accepted = new Map<string, unknown>();
    request.mockImplementation(async (_path, init) => {
        const body = JSON.parse(init.body);
        if (accepted.has(body.idempotency_key)) return { ...generation, idempotent: true };
        accepted.set(body.idempotency_key, generation); charges++; throw new ApiError(503, 'pair_acceptance_unknown');
    });
    const attempts = createGenerationAttempts({ request } as unknown as ApiClient, () => 'counting-key'); attempts.prepare(quote, input);
    await expect(attempts.confirm(quote)).rejects.toThrow();
    const result = await attempts.confirm(quote); flow.tracker.add(result, input); flow.tracker.add(result, input);
    expect(charges).toBe(1); expect(flow.tracker.snapshot().entries).toHaveLength(1);
});

test('a stale off response still closes the current account circuit', async () => {
    let reject!: (error: unknown) => void;
    request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    const old = flow.review(); flow.edit({ prompt: 'Changed while waiting' });
    reject(new ApiError(404, 'music_unavailable')); await old;
    expect(flow.snapshot().status).toBe('off'); request.mockClear(); await flow.review(); expect(request).not.toHaveBeenCalled();
});

test('declining consent on recovery does not downgrade an ambiguous attempt', async () => {
    const attempts = createGenerationAttempts({ request } as unknown as ApiClient, () => 'guard-recovery-key');
    attempts.prepare(quote, input); request.mockRejectedValueOnce(new ApiError(0, 'network'));
    await expect(attempts.confirm(quote)).rejects.toThrow();
    request.mockRejectedValueOnce(new ApiError(400, 'consent_declined'));
    await expect(attempts.confirm(quote)).rejects.toThrow();
    expect(attempts.snapshot()).toMatchObject({ phase: 'AMBIGUOUS', key: 'guard-recovery-key' });
});

test('an edit during a declined first confirmation cannot restore the old quote', async () => {
    await flow.review(); let reject!: (error: unknown) => void;
    request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    const confirming = flow.confirm(); flow.edit({ prompt: 'New input' });
    reject(new ApiError(400, 'consent_declined')); await confirming;
    expect(flow.attempts.snapshot()).toBeNull();
});

test('F1 ambiguous recovery ignores current model and length blockers and reuses its key', async () => {
    const changed = { ...entitlements, models: entitlements.models.map(model => ({ ...model })), custom_drafts: { ...entitlements.custom_drafts } };
    flow.dispose(); request.mockResolvedValueOnce(changed); flow = makeFlow(); await flow.load(); flow.edit(input);
    await flow.review(); request.mockRejectedValueOnce(new ApiError(503, 'pair_acceptance_unknown')); await flow.confirm();
    const pending = flow.attempts.snapshot()!;
    changed.models[0].available = false; changed.custom_drafts.title_max = 1;
    request.mockClear(); await flow.confirm();
    const submits = request.mock.calls.filter(([path]) => path === '/api/v1/music/generations');
    expect(submits).toHaveLength(1);
    expect(JSON.parse(submits[0][1].body)).toEqual({ quote_id: pending.quote.quote_id, idempotency_key: pending.key });
    expect(request.mock.calls.filter(([path]) => path === '/api/v1/music/entitlements')).toHaveLength(1);
    expect(flow.attempts.snapshot()).toBeNull(); expect(flow.tracker.snapshot().entries).toHaveLength(1);
});

describe.each(['first send', 'recovery'])('F2 attempt preservation on %s', phase => {
    test.each([[401, 'not_authenticated'], [403, 'account_frozen'], [500, 'internal'], [503, 'pair_acceptance_unknown'],
        [429, 'rate_limited'], [400, 'unrecognized_rejection'], [401, 'quote_expired'], [403, 'quote_expired']] as const)(
        'retains the key on %i %s', async (status, code) => {
            const attempts = createGenerationAttempts({ request } as unknown as ApiClient, () => 'preserved-key');
            attempts.prepare(quote, input);
            if (phase === 'recovery') {
                request.mockRejectedValueOnce(new ApiError(0, 'network'));
                await expect(attempts.confirm(quote)).rejects.toThrow();
            }
            request.mockRejectedValueOnce(new ApiError(status, code));
            await expect(attempts.confirm(quote)).rejects.toMatchObject({ status, code });
            expect(attempts.snapshot()).toMatchObject({ key: 'preserved-key', phase: 'AMBIGUOUS', input });
            await attempts.confirm(quote);
            const sends = request.mock.calls.filter(([path]) => path.endsWith('/generations'));
            expect(sends.every(([, init]) => JSON.parse(init.body).idempotency_key === 'preserved-key')).toBe(true);
            expect(attempts.snapshot()).toBeNull();
        });
});

test.each([[409, 'quote_expired'], [409, 'quote_stale'], [409, 'quote_already_used'], [402, 'insufficient_balance'],
    [400, 'prompt_not_allowed'], [400, 'invalid_request'], [400, 'invalid_inputs'], [400, 'quote_id_invalid'],
    [400, 'idempotency_key_invalid'], [409, 'idempotency_conflict'], [409, 'revision_conflict'],
    [400, 'invalid_json'], [413, 'body_too_large'], [404, 'not_found'], [400, 'no_balance_row']] as const)(
    'F2 definitive rejection %i %s clears an ambiguous attempt', async (status, code) => {
        const attempts = createGenerationAttempts({ request } as unknown as ApiClient, () => 'definitive-key');
        attempts.prepare(quote, input); request.mockRejectedValueOnce(new ApiError(0, 'network'));
        await expect(attempts.confirm(quote)).rejects.toThrow();
        request.mockRejectedValueOnce(new ApiError(status, code));
        await expect(attempts.confirm(quote)).rejects.toMatchObject({ code }); expect(attempts.snapshot()).toBeNull();
    });
test('an accepted generation clears what it sent but keeps text typed while it was in flight', async () => {
    flow.edit({ prompt: 'Song A' }); await flow.review();
    const wait = deferred(); request.mockImplementationOnce(() => wait.promise);
    const confirming = flow.confirm();
    flow.edit({ prompt: 'Song B' });
    wait.resolve(generation); await confirming;
    expect(flow.snapshot().input.prompt).toBe('Song B');
});
test('a saved draft fills an empty form only with a restored flag, and Start fresh clears its words', async () => {
    const saved = { ...draft, revision: 3, title: 'Paper lanterns', lyrics: '[Verse]\nold words', styles: 'folk' };
    request.mockImplementation(async (path: string) => path.endsWith('/drafts/custom') ? { draft: saved } : entitlements);
    flow.edit({ mode: 'custom', title: '', lyrics: '', styles: '' }); await flow.loadDraft();
    expect(flow.snapshot()).toMatchObject({ restored: true, input: { lyrics: saved.lyrics, title: saved.title } });
    flow.startFresh();
    expect(flow.snapshot()).toMatchObject({ restored: false, input: { title: '', lyrics: '', styles: '' }, draft: { revision: 3 } });
});
test('words typed while the draft loads are kept; the draft only supplies its revision', async () => {
    const saved = { ...draft, revision: 4, lyrics: 'old words' };
    const wait = deferred();
    request.mockImplementation(async (path: string) => path.endsWith('/drafts/custom') ? wait.promise : entitlements);
    flow.edit({ mode: 'custom', title: '', lyrics: '', styles: '' });
    const loading = flow.loadDraft(); flow.edit({ lyrics: 'my new words' });
    wait.resolve({ draft: saved }); await loading;
    expect(flow.snapshot()).toMatchObject({ restored: false, input: { lyrics: 'my new words' }, draft: { revision: 4 }, conflict: saved });
});
test('a Suno model starts with vocals; a model without a voice stays instrumental', async () => {
    request.mockImplementation(async () => ({ ...crunEntitlements, models: [crunEntitlements.models[1]] }));
    const suno = makeFlow(); await suno.load();
    expect(suno.snapshot().input.instrumental).toBe(false); suno.dispose();
    request.mockImplementation(async () => crunEntitlements);
    const required = makeFlow(); await required.load();
    expect(required.snapshot().input.instrumental).toBe(true); required.dispose();
    expect(flow.snapshot().input.instrumental).toBe(true);
});

describe('custom draft autosave (gap 5)', () => {
    const puts = () => request.mock.calls.filter(([path, init]) => path.endsWith('/drafts/custom') && init?.method === 'PUT');
    const body = (n: number) => JSON.parse(puts()[n][1].body);
    const wait = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); };
    const holdNextPut = () => {
        const base = request.getMockImplementation()!, held = deferred(); let first = true;
        request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (first && init?.method === 'PUT') { first = false; await held.promise; }
            return base(path, init);
        });
        return held;
    };
    beforeEach(async () => { await customFlow(); jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] }); request.mockClear(); });
    afterEach(() => { resetNetworkState(); jest.useRealTimers(); });

    test('saves once, 650 ms after the last edit, and never while typing continues', async () => {
        for (const lyrics of ['a', 'ab', 'abc']) { flow.edit({ lyrics }); await wait(400); }
        expect(puts()).toHaveLength(0);
        await wait(249); expect(puts()).toHaveLength(0);
        await wait(1); expect(puts()).toHaveLength(1);
        expect(body(0)).toMatchObject({ lyrics: 'abc', styles: custom.styles, title: custom.title, revision: draft.revision });
        expect(flow.snapshot().saveStatus).toBe('saved');
        expect(flow.snapshot().draft!.revision).toBe(draft.revision + 1);
        await wait(5000); expect(puts()).toHaveLength(1);
    });

    test('one save at a time; words typed during a save are kept and saved next with the new revision', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650);
        expect(flow.snapshot().saveStatus).toBe('saving');
        flow.edit({ lyrics: 'two' }); await wait(650);
        expect(puts()).toHaveLength(1);
        held.resolve(undefined); await wait(0);
        expect(flow.snapshot().input.lyrics).toBe('two');
        await wait(650);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'two', revision: draft.revision + 1 });
        expect(flow.snapshot().saveStatus).toBe('saved');
    });

    test('a revision conflict shows the existing choice and pauses autosave until Keep mine', async () => {
        const server = { ...draft, revision: 9, lyrics: 'server words' };
        request.mockRejectedValueOnce(draftConflict(server));
        flow.edit({ lyrics: 'mine' }); await wait(650);
        expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: server, saveStatus: 'idle' });
        await wait(5000); expect(puts()).toHaveLength(1);
        flow.keepMine(); await wait(650);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'mine', revision: 9 });
    });

    test('Use saved takes the server words without saving them again', async () => {
        const server = { ...draft, revision: 9, lyrics: 'server words' };
        request.mockRejectedValueOnce(draftConflict(server));
        flow.edit({ lyrics: 'mine' }); await wait(650);
        flow.useServer(); await wait(5000);
        expect(flow.snapshot().input.lyrics).toBe('server words');
        expect(puts()).toHaveLength(1);
    });

    test('a stale contract refreshes the draft and keeps the words on screen', async () => {
        request.mockRejectedValueOnce(new ApiError(409, 'contract_stale'));
        request.mockResolvedValueOnce({ draft: { ...draft, revision: 5 } });
        flow.edit({ lyrics: 'kept' }); await wait(650); await wait(650);
        expect(flow.snapshot()).toMatchObject({ conflict: null, input: { lyrics: 'kept' } });
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'kept', revision: 5 });
    });

    test('network errors are silent and retried by the next edit or a flush', async () => {
        request.mockRejectedValueOnce(new ApiError(0, 'network'));
        flow.edit({ lyrics: 'x' }); await wait(650);
        expect(flow.snapshot()).toMatchObject({ error: null, saveStatus: 'idle' });
        await wait(5000); expect(puts()).toHaveLength(1);
        await flow.flushAutosave();
        expect(puts()).toHaveLength(2); expect(body(1)).toMatchObject({ lyrics: 'x' });
    });

    test('offline: nothing is sent; the next edit online saves', async () => {
        markOffline();
        flow.edit({ lyrics: 'offline words' }); await wait(2000);
        expect(puts()).toHaveLength(0);
        markOnline();
        flow.edit({ lyrics: 'online words' }); await wait(650);
        expect(puts()).toHaveLength(1); expect(body(0)).toMatchObject({ lyrics: 'online words' });
    });

    test('simple mode never autosaves', async () => {
        await flow.flushAutosave(); request.mockClear(); // the custom words are already saved
        flow.edit({ mode: 'simple' }); flow.edit({ prompt: 'piano', title: 'Night' }); await wait(5000);
        expect(puts()).toHaveLength(0);
    });

    // Leaving custom mode: the words typed there are still owed a save, and nothing typed in simple mode is.
    const leave = () => flow.edit({ mode: 'simple', prompt: flow.snapshot().input.prompt, styles: flow.snapshot().input.styles });
    const enter = () => flow.edit({ mode: 'custom', prompt: flow.snapshot().input.prompt, styles: flow.snapshot().input.styles });

    test('leaving custom mode inside the pause saves the custom words once, with the custom model', async () => {
        flow.edit({ lyrics: 'last words' }); await wait(100);
        leave(); await wait(0);
        expect(puts()).toHaveLength(1);
        expect(body(0)).toMatchObject({ lyrics: 'last words', styles: custom.styles, title: custom.title, model_id: custom.model_id, revision: draft.revision });
        await wait(5000); await flow.flushAutosave();
        expect(puts()).toHaveLength(1);
        expect(flow.snapshot().input.mode).toBe('simple');
    });

    test('leaving with nothing unsaved sends nothing', async () => {
        flow.edit({ lyrics: 'kept' }); await wait(650); expect(puts()).toHaveLength(1);
        leave(); await wait(5000); await flow.flushAutosave();
        expect(puts()).toHaveLength(1);
    });

    test('leaving while an earlier save runs saves the newer words next, with the new revision', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650);
        flow.edit({ lyrics: 'two' }); leave(); await wait(2000);
        expect(puts()).toHaveLength(1);
        held.resolve(undefined); await wait(0);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'two', revision: draft.revision + 1 });
        await wait(5000); expect(puts()).toHaveLength(2);
    });

    test('leaving while a review save runs saves the newer words after it', async () => {
        const held = holdNextPut();
        const review = flow.review(); await wait(0);
        flow.edit({ lyrics: 'typed during review' }); leave();
        expect(puts()).toHaveLength(1);
        held.resolve(undefined); await review; await wait(0);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'typed during review', revision: draft.revision + 1 });
    });

    test.each(['network', 'contract_stale'])('leaving while a review save runs and fails with %s still saves its words', async code => {
        let reject!: (error: unknown) => void;
        request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
        const review = flow.review(); await wait(0); leave();
        reject(new ApiError(code === 'network' ? 0 : 409, code)); await review; await wait(0);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: custom.lyrics, title: custom.title, revision: draft.revision });
        expect(flow.snapshot()).toMatchObject({ error: null, input: { mode: 'simple' } });
        expect(request.mock.calls.filter(([path]) => path.endsWith('/generation-quotes'))).toHaveLength(0);
    });

    test('leaving while a review refreshes a stale contract keeps the words and never overwrites newer ones', async () => {
        const newer = { ...draft, revision: 9, lyrics: 'newer on another phone' }, held = deferred();
        const base = request.getMockImplementation()!;
        request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (!path.endsWith('/drafts/custom')) return base(path, init);
            if (!init) { await held.promise; return { draft: newer }; }
            throw new ApiError(409, 'contract_stale');
        });
        const review = flow.review(); await wait(0);
        flow.edit({ lyrics: 'typed last' }); leave();
        held.resolve(undefined); await review; await wait(5000);
        expect(puts().every(([, init]) => JSON.parse(init.body).revision === draft.revision)).toBe(true);
        enter();
        expect(flow.snapshot()).toMatchObject({ conflict: newer, input: { lyrics: 'typed last' } });
    });

    test('words typed before the draft loads are not written blind after leaving; they return to the form', async () => {
        flow.dispose(); flow = makeFlow(); await flow.load(); flow.edit({ mode: 'custom' });
        const held = deferred(), base = request.getMockImplementation()!;
        request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (path.endsWith('/drafts/custom') && !init) { await held.promise; return { draft: { ...draft, revision: 4, lyrics: 'old song' } }; }
            return base(path, init);
        });
        const loading = flow.loadDraft(); flow.edit({ title: custom.title, lyrics: 'early words' }); leave(); flow.edit({ title: 'Simple title' });
        held.resolve(undefined); await loading; await wait(5000); await flow.flushAutosave();
        expect(puts()).toHaveLength(0);
        enter(); await flow.loadDraft(); await wait(5000); await flow.flushAutosave();
        expect(puts()).toHaveLength(0);
        expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: { lyrics: 'old song' }, input: { lyrics: 'early words', title: custom.title } });
        flow.keepMine(); await wait(650);
        expect(puts()).toHaveLength(1); expect(body(0)).toMatchObject({ lyrics: 'early words', title: custom.title, revision: 4 });
    });

    test('words typed while the draft loads are saved once it has loaded, without another edit', async () => {
        flow.dispose(); flow = makeFlow(); await flow.load(); flow.edit({ mode: 'custom' });
        const held = deferred(), base = request.getMockImplementation()!;
        request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (path.endsWith('/drafts/custom') && !init) { await held.promise; return { draft: { ...draft, revision: 4 } }; }
            return base(path, init);
        });
        const loading = flow.loadDraft(); flow.edit({ lyrics: 'early words' }); await wait(2000);
        expect(puts()).toHaveLength(0);
        held.resolve(undefined); await loading; await wait(650);
        expect(puts()).toHaveLength(1); expect(body(0)).toMatchObject({ lyrics: 'early words', revision: 4 });
        expect(flow.snapshot().input.lyrics).toBe('early words');
    });

    test('a stale contract whose refresh fails is refreshed again by the next flush', async () => {
        request.mockRejectedValueOnce(new ApiError(409, 'contract_stale')).mockRejectedValueOnce(new ApiError(0, 'network'));
        flow.edit({ lyrics: 'mine' }); await wait(5000);
        expect(puts()).toHaveLength(1);
        request.mockRejectedValueOnce(new ApiError(409, 'contract_stale')).mockResolvedValueOnce({ draft: { ...draft, revision: 5 } });
        await flow.flushAutosave(); await wait(5000);
        expect(puts()).toHaveLength(3); expect(body(2)).toMatchObject({ lyrics: 'mine', revision: 5 });
    });

    // a. A review clears the unsaved mark before its own save, so a failed save must put it back.
    test('a review save that fails on the network is retried once by the next flush, with the newest text', async () => {
        flow.edit({ lyrics: 'review words' });
        request.mockRejectedValueOnce(new ApiError(0, 'network'));
        await flow.review(); await wait(5000);
        expect(puts()).toHaveLength(1); expect(flow.snapshot().error).toBe('network');
        await flow.flushAutosave(); await flow.flushAutosave(); await wait(5000);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'review words', revision: draft.revision });
    });

    test('words typed while a review save fails are the ones retried', async () => {
        let reject!: (error: unknown) => void;
        request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
        const review = flow.review(); await wait(0); flow.edit({ lyrics: 'newest' });
        reject(new ApiError(0, 'network')); await review; await flow.flushAutosave(); await wait(5000);
        expect(puts()).toHaveLength(2); expect(body(1)).toMatchObject({ lyrics: 'newest' });
    });

    test.each(['custom', 'simple'] as const)('a review save that hits a conflict is not retried (%s mode by then)', async mode => {
        const server = { ...draft, revision: 9, lyrics: 'server words' };
        let reject!: (error: unknown) => void;
        request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
        const review = flow.review(); await wait(0); if (mode === 'simple') leave();
        reject(draftConflict(server)); await review;
        await flow.flushAutosave(); await wait(5000);
        expect(puts()).toHaveLength(1);
        if (mode === 'simple') enter();
        expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: server });
    });

    test('a review on a stale contract shows the server words and does not save them back', async () => {
        const server = { ...draft, revision: 5, lyrics: 'server words' };
        flow.edit({ lyrics: 'mine' });
        const base = request.getMockImplementation()!;
        request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (path.endsWith('/drafts/custom')) { if (init) throw new ApiError(409, 'contract_stale'); return { draft: server }; }
            return base(path, init);
        });
        await flow.review(); await flow.flushAutosave(); await wait(5000);
        expect(flow.snapshot()).toMatchObject({ input: { lyrics: 'server words' }, previousText: { lyrics: 'mine' } });
        expect(puts()).toHaveLength(1);
    });

    test('words typed while a review refreshes a stale contract are kept on screen and saved', async () => {
        const held = deferred(), base = request.getMockImplementation()!; let stale = true;
        request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (!path.endsWith('/drafts/custom')) return base(path, init);
            if (!init) { await held.promise; return { draft: { ...draft, revision: 5, lyrics: 'server words' } }; }
            if (stale) { stale = false; throw new ApiError(409, 'contract_stale'); }
            return base(path, init);
        });
        const review = flow.review(); await wait(0); flow.edit({ lyrics: 'typed last' });
        held.resolve(undefined); await review; await wait(5000);
        expect(flow.snapshot().input.lyrics).toBe('typed last');
        expect(JSON.parse(puts().at(-1)![1].body)).toMatchObject({ lyrics: 'typed last' });
    });

    test('a review whose contract refresh fails still owes its words a save', async () => {
        flow.edit({ lyrics: 'mine' });
        request.mockRejectedValueOnce(new ApiError(409, 'contract_stale')).mockRejectedValueOnce(new ApiError(0, 'network'));
        await flow.review(); await wait(5000); expect(puts()).toHaveLength(1);
        await flow.flushAutosave();
        expect(puts()).toHaveLength(2); expect(body(1)).toMatchObject({ lyrics: 'mine' });
    });

    // b. "Saving..." ends when nothing is being saved any more.
    test.each(['online', 'offline'])('"Saving" clears after leaving with a newer edit pending (%s)', async net => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650);
        flow.edit({ lyrics: 'two' }); leave(); if (net === 'offline') markOffline();
        held.resolve(undefined); await wait(5000);
        expect(flow.snapshot().saveStatus).toBe(net === 'online' ? 'saved' : 'idle');
    });

    test('"Saving" clears when a review saves the pending words itself', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650); flow.edit({ lyrics: 'two' });
        const review = flow.review(); held.resolve(undefined); await review; await wait(5000);
        expect(puts()).toHaveLength(2); expect(flow.snapshot().saveStatus).toBe('saved');
    });

    // c. Only an edit made in custom mode can cause a save.
    test.each([['title', { title: 'Simple title' }], ['model', { model_id: entitlements.models[1].id }]])(
        'a %s change made in simple mode causes no save, also after switching back', async (_name, patch) => {
            await flow.flushAutosave(); leave(); request.mockClear();
            flow.edit(patch); await wait(5000); await flow.flushAutosave();
            enter(); await wait(5000); await flow.flushAutosave();
            expect(puts()).toHaveLength(0);
            flow.edit({ lyrics: 'custom edit' }); await wait(650);
            expect(puts()).toHaveLength(1);
            expect(body(0)).toMatchObject({ lyrics: 'custom edit', title: flow.snapshot().input.title });
        });

    test('simple-mode typing never reaches the draft, not even with a save from leaving still waiting', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650);
        flow.edit({ lyrics: 'two' }); leave();
        flow.edit({ title: 'Simple title', prompt: 'piano' });
        held.resolve(undefined); await wait(5000);
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ lyrics: 'two', title: custom.title });
    });

    test('a title typed in simple mode is not saved by a quick look at custom mode', async () => {
        leave(); await wait(5000); request.mockClear();
        flow.edit({ title: 'Simple title' }); enter(); await wait(100); leave(); await wait(5000);
        expect(puts()).toHaveLength(0);
    });

    test('words typed after coming back are saved last, never replaced by the save from leaving', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650);
        flow.edit({ lyrics: 'two' }); leave(); enter(); flow.edit({ lyrics: 'three' });
        held.resolve(undefined); await wait(5000);
        expect(flow.snapshot().input.lyrics).toBe('three');
        expect(JSON.parse(puts().at(-1)![1].body)).toMatchObject({ lyrics: 'three' });
        expect(puts().map(([, init]) => JSON.parse(init.body).revision)).toEqual([0, 1, 2].map(n => draft.revision + n));
    });

    test('a conflict found after leaving overwrites nothing, stays out of simple mode, and asks on return', async () => {
        const server = { ...draft, revision: 9, lyrics: 'newer on another phone' };
        request.mockRejectedValueOnce(draftConflict(server));
        flow.edit({ lyrics: 'mine' }); leave(); await wait(5000); await flow.flushAutosave();
        expect(puts()).toHaveLength(1);
        expect(flow.snapshot()).toMatchObject({ error: null, conflict: null });
        enter(); await wait(5000);
        expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: server, input: { lyrics: 'mine' } });
        expect(puts()).toHaveLength(1);
        flow.keepMine(); await wait(650);
        expect(body(1)).toMatchObject({ lyrics: 'mine', revision: 9 });
    });

    test('leaving with a conflict on screen keeps it for the return', async () => {
        const server = { ...draft, revision: 9, lyrics: 'server words' };
        request.mockRejectedValueOnce(draftConflict(server));
        flow.edit({ lyrics: 'mine' }); await wait(650);
        leave(); await wait(5000); expect(puts()).toHaveLength(1);
        enter(); await wait(5000);
        expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: server }); expect(puts()).toHaveLength(1);
    });

    test('a stale contract after leaving is refreshed, but newer server words are never overwritten', async () => {
        request.mockRejectedValueOnce(new ApiError(409, 'contract_stale'));
        request.mockResolvedValueOnce({ draft });
        flow.edit({ lyrics: 'kept' }); leave(); await wait(0);
        expect(puts()).toHaveLength(2); expect(body(1)).toMatchObject({ lyrics: 'kept' });
        enter(); flow.edit({ lyrics: 'mine' });
        const newer = { ...draft, revision: 9, lyrics: 'newer' };
        request.mockRejectedValueOnce(new ApiError(409, 'contract_stale'));
        request.mockResolvedValueOnce({ draft: newer });
        leave(); await wait(5000);
        expect(puts()).toHaveLength(3);
        enter(); expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: newer });
    });

    test.each(['before', 'after'])('a save that fails %s leaving is retried by the next flush', async when => {
        let reject!: (error: unknown) => void;
        request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
        flow.edit({ lyrics: 'x' });
        if (when === 'before') { await wait(650); leave(); } else leave();
        reject(new ApiError(0, 'network')); await wait(5000);
        expect(puts()).toHaveLength(1); expect(flow.snapshot().error).toBeNull();
        flow.edit({ title: 'Simple title' });
        await flow.flushAutosave();
        expect(puts()).toHaveLength(2); expect(body(1)).toMatchObject({ lyrics: 'x', title: custom.title });
    });

    test('words typed offline and left behind are saved by a flush once online', async () => {
        markOffline(); flow.edit({ lyrics: 'offline words' }); leave(); await wait(5000);
        expect(puts()).toHaveLength(0);
        markOnline(); await flow.flushAutosave();
        expect(puts()).toHaveLength(1); expect(body(0)).toMatchObject({ lyrics: 'offline words' });
    });

    test('nothing is saved after an account switch closes the flow', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'one' }); await wait(650);
        flow.edit({ lyrics: 'two' }); leave(); flow.dispose();
        held.resolve(undefined); await wait(5000); await flow.flushAutosave();
        expect(puts()).toHaveLength(1);
    });

    test('review after edits sends exactly one save before the quote', async () => {
        flow.edit({ lyrics: 'review me' });
        await flow.review(); await wait(5000);
        expect(puts()).toHaveLength(1);
        const order = request.mock.calls.map(([path]) => path.split('/').pop());
        expect(order.indexOf('custom')).toBeLessThan(order.indexOf('generation-quotes'));
        expect(flow.snapshot().conflict).toBeNull();
    });

    test('review waits for an autosave in flight, then saves with the newer revision', async () => {
        const held = holdNextPut();
        flow.edit({ lyrics: 'first' }); await wait(650);
        const review = flow.review(); held.resolve(undefined); await review;
        expect(puts()).toHaveLength(2);
        expect(body(1)).toMatchObject({ revision: draft.revision + 1 });
        expect(flow.snapshot().conflict).toBeNull();
        expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED');
    });

    // Autosave never replaces saved words unless the person changed them in custom mode or chose Keep mine.
    describe('saved words are never replaced without a choice', () => {
        const saved = { ...draft, revision: 4, title: 'Old song', lyrics: 'saved verse', styles: 'folk' };
        const sent = () => puts().map(([, init]) => { const { title, lyrics, styles, revision } = JSON.parse(init.body); return { title, lyrics, styles, revision }; });
        const settle = async () => { await wait(5000); await flow.flushAutosave(); await wait(5000); };
        // A new session with a saved draft on the server.
        const reopen = async (server: typeof draft = saved) => {
            const base = request.getMockImplementation()!;
            request.mockImplementation(async (path: string, init?: RequestInit) => path.endsWith('/drafts/custom') && !init ? { draft: server } : base(path, init));
            flow.dispose(); flow = makeFlow(); await flow.load(); request.mockClear();
        };
        const holdNextGet = () => {
            const base = request.getMockImplementation()!, held = deferred(); let first = true;
            request.mockImplementation(async (path: string, init?: RequestInit) => {
                if (first && path.endsWith('/drafts/custom') && !init) { first = false; await held.promise; }
                return base(path, init);
            });
            return held;
        };
        const open = async () => { enter(); await flow.loadDraft(); };
        const choice = (mine: object) => {
            expect(sent()).toEqual([]);
            expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: { title: 'Old song', lyrics: 'saved verse', styles: 'folk' }, input: mine });
        };

        test('a title from simple mode neither hides nor replaces them', async () => {
            await reopen(); flow.edit({ title: 'Simple title' }); await open(); await settle();
            expect(flow.snapshot()).toMatchObject({ restored: true, conflict: null, input: { title: 'Old song', lyrics: 'saved verse', styles: 'folk' } });
            expect(sent()).toEqual([]);
            flow.edit({ lyrics: 'saved verse!' }); await wait(650);
            expect(sent()).toEqual([{ title: 'Old song', lyrics: 'saved verse!', styles: 'folk', revision: 4 }]);
        });

        test('a title from simple mode stays when the saved song has none', async () => {
            await reopen({ ...saved, title: '' }); flow.edit({ title: 'Simple title' }); await open(); await settle();
            expect(flow.snapshot().input).toMatchObject({ title: 'Simple title', lyrics: 'saved verse' }); expect(sent()).toEqual([]);
        });

        test.each([['title', { title: 'T' }], ['lyrics', { lyrics: 'early' }]])('%s typed during the load asks first, also on a flush', async (_name, patch) => {
            await reopen(); enter(); const held = holdNextGet(), loading = flow.loadDraft();
            flow.edit(patch); await flow.flushAutosave(); held.resolve(undefined); await loading; await settle();
            choice(patch);
            flow.edit({ styles: 'more' }); await settle(); choice({ ...patch, styles: 'more' });
            await flow.review(); choice({ ...patch, styles: 'more' });
            flow.keepMine(); await settle();
            expect(sent()).toEqual([{ title: '', lyrics: '', ...patch, styles: 'more', revision: 4 }]);
        });

        test('a setting changed during the load still shows them', async () => {
            await reopen(); enter(); const held = holdNextGet(), loading = flow.loadDraft();
            flow.edit({ duration: 20 }); held.resolve(undefined); await loading; await settle();
            expect(flow.snapshot()).toMatchObject({ restored: true, input: { lyrics: 'saved verse', duration: 20 } }); expect(sent()).toEqual([]);
        });

        test('leaving during the load, with or without typing, and returning', async () => {
            await reopen(); enter(); let held = holdNextGet(), loading = flow.loadDraft();
            leave(); held.resolve(undefined); await loading; await open(); await settle();
            expect(flow.snapshot()).toMatchObject({ restored: true, input: { lyrics: 'saved verse' } }); expect(sent()).toEqual([]);
            await reopen(); enter(); held = holdNextGet(); loading = flow.loadDraft();
            flow.edit({ title: 'Typed' }); leave(); held.resolve(undefined); await loading; await settle(); expect(sent()).toEqual([]);
            await open(); await settle(); choice({ title: 'Typed' });
            leave(); await settle(); expect(sent()).toEqual([]); enter(); await settle(); choice({ title: 'Typed' });
            flow.useServer(); await settle(); expect(sent()).toEqual([]);
            expect(flow.snapshot()).toMatchObject({ conflict: null, error: null, input: { title: 'Old song', lyrics: 'saved verse' } });
        });

        test.each([['custom', 9], ['custom', 4], ['custom', 2], ['simple', 9], ['simple', 4], ['simple', 2]] as const)('a stale contract with other words asks first (%s mode, revision %i)', async (mode, revision) => {
            await reopen(); await open();
            const fresh = { ...saved, revision, lyrics: 'words of the other contract' };
            request.mockRejectedValueOnce(new ApiError(409, 'contract_stale')).mockResolvedValueOnce({ draft: fresh });
            flow.edit({ lyrics: 'mine' }); if (mode === 'simple') leave(); await settle();
            expect(sent()).toHaveLength(1); // the refused one
            if (mode === 'simple') { expect(flow.snapshot().conflict).toBeNull(); enter(); await settle(); }
            expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: fresh, input: { lyrics: 'mine' } });
            flow.edit({ lyrics: 'mine too' }); leave(); await settle(); enter(); await settle();
            expect(sent()).toHaveLength(1);
            flow.keepMine(); await settle();
            expect(sent().slice(1)).toEqual([{ title: 'Old song', lyrics: 'mine too', styles: 'folk', revision }]);
        });

        test('words left behind during a save are gone after Use saved, and never sent before Keep mine', async () => {
            for (const pick of ['useServer', 'keepMine'] as const) {
                await reopen(); await open();
                let reject!: (error: unknown) => void;
                request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
                flow.edit({ lyrics: 'one' }); await wait(650); flow.edit({ lyrics: 'two' }); leave(); enter();
                reject(draftConflict({ ...saved, revision: 9, lyrics: 'other device' })); await settle();
                expect(sent()).toHaveLength(1);
                flow[pick](); await settle();
                if (pick === 'useServer') expect(sent()).toHaveLength(1);
                else expect(sent().slice(1)).toEqual([{ title: 'Old song', lyrics: 'two', styles: 'folk', revision: 9 }]);
                flow.edit({ title: 'Next' }); await settle();
                expect(sent().at(-1)).toMatchObject({ title: 'Next', lyrics: pick === 'useServer' ? 'other device' : 'two' });
            }
        });

        test.each([['fal', entitlements, {}], ['Suno', crunEntitlements, { id: 'd1', provider_contract: 'crun-suno-v1' }]] as const)(
            'a simple song in between leaves the custom words in place (%s)', async (_name, projection, identity) => {
                const base = request.getMockImplementation()!, crun = projection === crunEntitlements;
                request.mockImplementation(async (path: string, init?: RequestInit) => path.endsWith('/entitlements') ? projection
                    : path.endsWith('/generation-quotes') && crun ? { ...quote, ...identity, id: undefined, credits_per_candidate: 4, total_credits: 8, balance_after: 92 } : base(path, init));
                await reopen({ ...draft, ...identity }); await open();
                flow.edit({ title: 'Mine', lyrics: 'my lyrics', styles: 'folk' }); await wait(650);
                expect(sent()).toHaveLength(1);
                leave(); flow.edit({ model_id: input.model_id, prompt: 'ambient music', title: 'Simple title' }); await flow.review();
                expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED'); await flow.confirm();
                expect(flow.snapshot().input).toMatchObject({ mode: 'simple', prompt: '' });
                enter(); await flow.loadDraft(); await settle();
                expect(flow.snapshot().input).toMatchObject({ title: 'Mine', lyrics: 'my lyrics', styles: 'folk' });
                expect(sent()).toHaveLength(1);
                flow.edit({ styles: 'jazz' }); await settle();
                expect(sent().slice(1)).toEqual([expect.objectContaining({ title: 'Mine', lyrics: 'my lyrics', styles: 'jazz' })]);
            });

        test('a simple song accepted after the return to custom mode clears nothing there', async () => {
            await reopen(); await open(); leave(); flow.edit({ model_id: input.model_id, prompt: 'ambient music' }); await flow.review();
            const held = deferred(); request.mockImplementationOnce(() => held.promise);
            const confirming = flow.confirm(); enter(); held.resolve(generation); await confirming;
            flow.edit({ styles: 'jazz' }); await settle();
            expect(sent()).toEqual([{ title: 'Old song', lyrics: 'saved verse', styles: 'jazz', revision: 4 }]);
        });

        test.each(['stay', 'leave'])('a field emptied after a custom song is no edit: only what the person types next is saved (%s)', async how => {
            await reopen(); await open(); flow.edit({ instrumental: false }, true); await flow.review(); await flow.confirm();
            expect(flow.snapshot().input).toMatchObject({ title: '', lyrics: '', styles: '' });
            request.mockClear(); if (how === 'leave') { leave(); enter(); }
            flow.edit({ title: 'Next song' }); await settle();
            expect(sent()).toEqual([expect.objectContaining({ title: 'Next song', lyrics: 'saved verse', styles: 'folk' })]);
            flow.edit({ lyrics: 'new' }); flow.edit({ lyrics: '' }); await settle();
            expect(sent()[1]).toMatchObject({ title: 'Next song', lyrics: '', styles: 'folk' });
        });

        test('Start fresh and clearing a field are choices', async () => {
            await reopen(); await open(); flow.edit({ styles: '' }); await settle();
            expect(sent()[0]).toMatchObject({ lyrics: 'saved verse', styles: '' });
            flow.startFresh(); await settle();
            expect(sent()[1]).toMatchObject({ title: '', lyrics: '', styles: '' });
        });

        test('Start fresh after a custom song saves the empty fields', async () => {
            await reopen(); await open(); flow.edit({ instrumental: false }, true); await flow.review(); await flow.confirm();
            request.mockClear(); await settle(); expect(sent()).toEqual([]);
            flow.startFresh(); await settle();
            expect(sent()).toEqual([expect.objectContaining({ title: '', lyrics: '', styles: '' })]);
        });

        test('a conflict found by a review stays visible when a setting changes meanwhile', async () => {
            await reopen(); await open(); flow.edit({ instrumental: false, lyrics: 'mine' }, true);
            let reject!: (error: unknown) => void;
            request.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
            const review = flow.review(); await wait(0); flow.edit({ duration: 20 });
            reject(draftConflict({ ...saved, revision: 9 })); await review; await settle();
            expect(sent()).toHaveLength(1); choiceShown();
            flow.keepMine(); await settle(); expect(sent()[1]).toMatchObject({ lyrics: 'mine', revision: 9 });
        });
        // As PUT /drafts/custom answers: the conflict's draft never names its contract, and Suno refuses a save that sends none.
        describe.each([['fal', entitlements, 'fal-ace-v1'], ['Suno', crunEntitlements, 'crun-suno-v1']] as const)('a conflict answered as the route does (%s)', (_name, projection, first) => {
            let server: typeof draft, active: string, quoted: string[];
            const start = async (rights: boolean, title = 'Song') => {
                const base = request.getMockImplementation()!;
                server = { ...draft, id: crunDraft.id, revision: 3, title, lyrics: 'first words', styles: 'folk' }; active = first; quoted = [];
                request.mockImplementation(async (path: string, init?: RequestInit) => {
                    if (path.endsWith('/entitlements')) return projection;
                    const sentBody = init?.body ? JSON.parse(init.body as string) : null;
                    if (path.endsWith('/drafts/custom')) {
                        if (!sentBody) return { provider_contract: active, draft: server };
                        if (sentBody.provider_contract ? sentBody.provider_contract !== active : active === 'crun-suno-v1') throw new ApiError(409, 'contract_stale');
                        if (sentBody.revision !== server.revision) throw draftConflict(server);
                        server = { ...server, title: sentBody.title, lyrics: sentBody.lyrics, styles: sentBody.styles, revision: server.revision + 1 };
                        return { draft: server };
                    }
                    if (path.endsWith('/generation-quotes')) {
                        quoted.push(sentBody.mode === 'custom' ? server.lyrics : sentBody.prompt);
                        return { ...quote, mode: sentBody.mode, model_id: sentBody.model_id ?? (sentBody.mode === 'custom' ? custom.model_id : flow.snapshot().input.model_id),
                            ...(first === 'crun-suno-v1' ? { provider_contract: first, credits_per_candidate: 4, total_credits: 8, balance_after: 92 } : {}) };
                    }
                    return base(path, init);
                });
                flow.dispose(); flow = makeFlow(); await flow.load(); enter(); await flow.loadDraft();
                flow.edit({ instrumental: false }, rights); await settle();
            };
            const otherDevice = () => { server = { ...server, lyrics: 'other device', revision: server.revision + 1 }; };
            const meet = async (by: 'autosave' | 'review' | 'parked autosave' | 'parked review') => {
                otherDevice(); flow.edit({ lyrics: 'mine' });
                if (by.endsWith('review')) {
                    const base = request.getMockImplementation()!, held = deferred(); let once = true;
                    request.mockImplementation(async (path: string, init?: RequestInit) => { if (once && init?.method === 'PUT') { once = false; await held.promise; } return base(path, init); });
                    const review = flow.review(); await wait(0); if (by === 'parked review') leave(); held.resolve(undefined); await review;
                } else if (by === 'parked autosave') leave();
                await settle();
                if (by.startsWith('parked')) { expect(flow.snapshot().conflict).toBeNull(); enter(); await settle(); }
                expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: { lyrics: 'other device' }, input: { lyrics: 'mine' } });
            };
            test.each([['autosave', true], ['autosave', false], ['review', true], ['parked autosave', true], ['parked autosave', false], ['parked review', true]] as const)(
                'Keep mine saves my words after a conflict from %s (rights %s)', async (by, rights) => {
                    await start(rights); await meet(by);
                    flow.keepMine(); await settle();
                    expect(server.lyrics).toBe('mine');
                    expect(flow.snapshot()).toMatchObject({ conflict: null, error: null, previousText: null, saveStatus: 'saved', input: { lyrics: 'mine' } });
                    expect(flow.attempts.snapshot()).toBeNull();
                    if (!rights) return;
                    await flow.review();
                    expect(quoted).toEqual(['mine']); expect(flow.attempts.snapshot()?.input.lyrics).toBe('mine');
                });
            test.each(['autosave', 'review'] as const)('Keep mine reviewed at once offers Confirm for my words only (%s)', async by => {
                await start(true); await meet(by);
                flow.keepMine(); await flow.review();
                expect(flow.snapshot()).toMatchObject({ conflict: null, previousText: null, input: { lyrics: 'mine' } });
                expect(quoted).toEqual(['mine']); expect(flow.attempts.snapshot()?.input.lyrics).toBe('mine');
            });
            test.each([['keepMine', 'autosave'], ['keepMine', 'parked autosave'], ['keepMine', 'review'], ['useServer', 'autosave'], ['useServer', 'parked autosave'], ['useServer', 'review']] as const)(
                '%s after another engine took over asks again before its saved words are replaced (%s)', async (pick, by) => {
                    await start(true); await meet(by);
                    // The other engine keeps its own words, with the same revision number.
                    active = active === 'fal-ace-v1' ? 'crun-suno-v1' : 'fal-ace-v1'; server = { ...server, title: 'Other', lyrics: 'words of the other engine' };
                    flow[pick](); if (pick === 'useServer') flow.edit({ lyrics: 'other device, more' }); await settle();
                    expect(server).toMatchObject({ title: 'Other', lyrics: 'words of the other engine' });
                    expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: { lyrics: 'words of the other engine' },
                        input: { lyrics: pick === 'keepMine' ? 'mine' : 'other device, more' } });
                    flow.keepMine(); await settle();
                    expect(server.lyrics).toBe(pick === 'keepMine' ? 'mine' : 'other device, more');
                });
            test.each(['autosave', 'review', 'parked autosave', 'parked review'] as const)('Use saved, then typing, saves without a second question (%s)', async by => {
                await start(true); await meet(by);
                flow.useServer(); flow.edit({ lyrics: 'other device, more' }); await settle();
                expect(server.lyrics).toBe('other device, more');
                expect(flow.snapshot()).toMatchObject({ conflict: null, error: null, input: { lyrics: 'other device, more' } });
            });
            // A title first typed in simple mode, then stored by the custom form, is the custom form's own.
            const simple = async (patch: Partial<typeof input>) => { flow.edit({ model_id: projection.models[0].id, ...patch }); };
            const simpleSong = async () => { await simple({ prompt: 'ambient music' }); await flow.review(); expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED'); await flow.confirm(); };
            const titled = async (save: 'autosave' | 'review' | 'leaving' | 'held') => {
                await start(true, ''); leave(); await simple({ title: 'Mine' }); enter(); flow.edit({ lyrics: 'my words' });
                if (save === 'autosave') await wait(650);
                else if (save === 'review') await flow.review();
                else if (save === 'leaving') { leave(); await settle(); enter(); }
                else { const held = holdNextPut(); await wait(650); leave(); held.resolve(undefined); await settle(); enter(); }
                expect(server).toMatchObject({ title: 'Mine', lyrics: 'my words' });
            };
            test.each([['autosave', true], ['review', true], ['leaving', true], ['held', true], ['autosave', false]] as const)(
                'a title from simple mode, stored by %s, is not replaced by a later simple title (song in between: %s)', async (save, song) => {
                    await titled(save); leave();
                    if (song) await simpleSong();
                    for (const title of song ? ['', 'Second'] : ['Second']) {
                        await simple({ title }); enter(); expect(flow.snapshot().input.title).toBe('Mine');
                        flow.edit({ lyrics: `my words ${title}` }); await settle();
                        expect(server).toMatchObject({ title: 'Mine', lyrics: `my words ${title}` }); leave();
                    }
                });
            test('a title changed in simple mode while its save runs is not claimed by that save', async () => {
                await start(true, ''); leave(); await simple({ title: 'One' }); enter(); flow.edit({ lyrics: 'my words' });
                const held = holdNextPut(); await wait(650); flow.edit({ title: 'Two' }); held.resolve(undefined); await settle();
                expect(server.title).toBe('Two');
                leave(); await simple({ title: 'Later' }); enter(); flow.edit({ lyrics: 'my words, more' }); await settle();
                expect(server).toMatchObject({ title: 'Two', lyrics: 'my words, more' });
            });
            test('Use saved keeps an available engine model when the saved one is gone', async () => {
                await start(true); otherDevice(); server = { ...server, model_id: 'retired-model' }; flow.edit({ lyrics: 'mine' }); await settle();
                flow.useServer(); expect(flow.snapshot().input).toMatchObject({ lyrics: 'other device', model_id: custom.model_id });
            });
            test('a Review save overtaken by a setting change still counts as saved: an emptied title does not bring the older one back', async () => {
                await start(true, 'Old title'); await flow.review(); await flow.confirm();
                expect(flow.snapshot().input).toMatchObject({ title: '', lyrics: '', styles: '' });
                flow.edit({ title: 'New title', lyrics: 'new words', styles: 'jazz' }, true);
                const held = holdNextPut(), review = flow.review(); await wait(0); flow.edit({ duration: 20 }); held.resolve(undefined); await review;
                expect(server).toMatchObject({ title: 'New title', lyrics: 'new words', styles: 'jazz' });
                expect(flow.snapshot().draft).toMatchObject({ title: 'New title', lyrics: 'new words', styles: 'jazz', revision: server.revision });
            });
            describe('the saved draft does not load', () => {
                const broken = async (words: Partial<typeof draft> = {}) => {
                    await start(false); Object.assign(server, words); flow.dispose(); flow = makeFlow(); await flow.load(); enter();
                    const base = request.getMockImplementation()!, held = deferred(); let first = true;
                    request.mockImplementation(async (path: string, init?: RequestInit) => {
                        if (first && path.endsWith('/drafts/custom') && !init) { first = false; await held.promise; throw new ApiError(0, 'network'); }
                        return base(path, init);
                    });
                    return { held, loading: flow.loadDraft() };
                };
                const empty = { title: '', lyrics: '', styles: '' };
                test.each([['typed while it loaded', 'same'], ['typed after it failed', 'same'], ['typed while it loaded', 'other'], ['typed after it failed', 'other']])(
                    'the error stays until Retry works; words %s are kept (%s saved words)', async (when, stored) => {
                        const { held, loading } = await broken(stored === 'same' ? empty : {});
                        if (when === 'typed while it loaded') flow.edit({ lyrics: 'typed' });
                        held.resolve(undefined); await loading;
                        expect(flow.snapshot()).toMatchObject({ error: 'network', draft: null, busy: false });
                        flow.edit({ lyrics: 'typed on' }); await settle();
                        expect(flow.snapshot()).toMatchObject({ error: 'network', input: { lyrics: 'typed on' } });
                        const before = server.lyrics, retry = flow.loadDraft();
                        expect(flow.snapshot()).toMatchObject({ error: null, busy: true });
                        await retry; await settle();
                        if (stored === 'same') {
                            expect(flow.snapshot()).toMatchObject({ error: null, conflict: null, saveStatus: 'saved' }); expect(server.lyrics).toBe('typed on');
                        } else {
                            expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: { lyrics: before } }); expect(server.lyrics).toBe(before);
                            flow.keepMine(); await settle(); expect(server.lyrics).toBe('typed on'); expect(flow.snapshot().error).toBeNull();
                        }
                        expect(flow.snapshot().input.lyrics).toBe('typed on');
                    });
                test('simple mode does not show it, and the return to custom mode loads again', async () => {
                    const { held, loading } = await broken(); held.resolve(undefined); await loading;
                    leave(); expect(flow.snapshot().error).toBeNull(); flow.edit({ prompt: 'rain' }); expect(flow.snapshot().error).toBeNull();
                    enter(); await flow.loadDraft(); expect(flow.snapshot()).toMatchObject({ error: null, input: { lyrics: 'first words' } });
                });
                test('a Retry that fails again shows it again', async () => {
                    const { held, loading } = await broken(); held.resolve(undefined); await loading;
                    request.mockRejectedValueOnce(new ApiError(500, 'internal')); await flow.loadDraft();
                    flow.edit({ lyrics: 'typed' }); expect(flow.snapshot()).toMatchObject({ error: 'internal', busy: false });
                });
            });
        });

        test('an engine that changes twice with no save in between never stops autosave', async () => {
            await reopen(); await open();
            const stale = () => new ApiError(409, 'contract_stale');
            // Both engines hold the same words, so no card opens. The second change comes before the retry: a round without a save.
            flow.edit({ lyrics: 'one' }); await wait(650); request.mockClear();
            request.mockRejectedValueOnce(stale()).mockResolvedValueOnce({ draft: { ...saved, lyrics: 'two' } }).mockRejectedValueOnce(stale());
            flow.edit({ lyrics: 'two' }); await wait(5000);
            expect(sent()).toHaveLength(2); expect(flow.snapshot()).toMatchObject({ conflict: null, saveStatus: 'idle' });
            request.mockRejectedValueOnce(stale()).mockResolvedValueOnce({ draft: { ...saved, lyrics: 'three' } });
            flow.edit({ lyrics: 'three' }); await wait(5000);
            expect(sent()).toHaveLength(4); expect(flow.snapshot()).toMatchObject({ conflict: null, saveStatus: 'saved', input: { lyrics: 'three' } });
        });
        test.each(['keepMine', 'useServer'] as const)('two engine changes end in a card; after %s autosave works again', async pick => {
            await reopen(); await open();
            const stale = () => new ApiError(409, 'contract_stale');
            request.mockRejectedValueOnce(stale()).mockResolvedValueOnce({ draft: { ...saved, lyrics: 'other engine' } });
            flow.edit({ lyrics: 'mine' }); await wait(5000); expect(flow.snapshot().conflict?.lyrics).toBe('other engine');
            flow[pick](); request.mockRejectedValueOnce(stale()).mockResolvedValueOnce({ draft: { ...saved, title: '', styles: '', lyrics: '' } });
            if (pick === 'useServer') flow.edit({ lyrics: 'typed on' });
            await settle();
            expect(sent().at(-1)).toMatchObject({ lyrics: pick === 'useServer' ? 'typed on' : 'mine' });
            expect(flow.snapshot()).toMatchObject({ conflict: null, saveStatus: 'saved' });
        });
        const choiceShown = () => expect(flow.snapshot()).toMatchObject({ error: 'conflict', conflict: { revision: 9 }, input: { lyrics: 'mine' } });
    });

    test('flush saves pending edits immediately', async () => {
        flow.edit({ lyrics: 'closing' });
        await flow.flushAutosave();
        expect(puts()).toHaveLength(1); expect(body(0)).toMatchObject({ lyrics: 'closing' });
        await wait(5000); expect(puts()).toHaveLength(1);
    });
});
