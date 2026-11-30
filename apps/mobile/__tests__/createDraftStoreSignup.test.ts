import { appCache, bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { POLICIES, createMemoryStorage } from '../src/lib/cache';
import { clearDraft, loadDraft, restoreSignupDraft, saveDraft } from '../src/lib/createDraftStore';
import { claimSignupDraft } from '../src/lib/signupClaim';
import { forgetSignupDraft, readSignupDraft, resolveSignupRecord, settleSignupDecision, pendingSignupDraft, resetSignupArrival, retireSignupDraft, writeSignupDraft } from '../src/lib/signupDraft';
import { fetchLibrarySync, toSharedDraft } from '../src/lib/librarySync';

jest.mock('../src/lib/librarySync', () => ({ ...jest.requireActual('../src/lib/librarySync'), fetchLibrarySync: jest.fn() }));
const words = { kind: 'image', modelId: 'flux-schnell', prompt: 'Arrival words' } as const;
const current = () => true;
const api = { request: jest.fn() };
const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
beforeEach(async () => {
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    resetCacheUser(); await bindCacheUser('A'); await appCache.clear(); await forgetSignupDraft();
    await writeSignupDraft(words); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current); settleSignupDecision('A');
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });

test.each(['throw', 'unconfirmed'] as const)('%s restore write keeps the record and displays the words', async failure => {
    const write = jest.spyOn(appCache, 'write');
    if (failure === 'throw') write.mockRejectedValue(new Error('disk')); else write.mockResolvedValue();
    expect((await restoreSignupDraft(words.modelId, 'A', current))?.prompt).toBe(words.prompt);
    resetSignupArrival(); await claimSignupDraft('A', current);
    expect(await pendingSignupDraft('A', words.modelId, current)).toEqual(words);
});

test('arrival wins even when the account draft timestamp is later than the phone clock', async () => {
    const old = { v: 1, modelId: words.modelId, prompt: 'Old account words', duration: null, aspect: null, count: 1, seed: '', negative: '' };
    await appCache.write(POLICIES.createDraft, old, 'A');
    jest.mocked(fetchLibrarySync).mockResolvedValue({ kind: 'ok', draft: { ...old, kind: 'image' }, draftUpdatedAt: Date.now() + 86400000 } as never);
    const arrival = await restoreSignupDraft(words.modelId, 'A', current);
    const shown = arrival ?? await loadDraft(words.modelId, undefined, 'A', api as never);
    expect(shown?.prompt).toBe(words.prompt);
    expect(fetchLibrarySync).not.toHaveBeenCalled();
    expect((await loadDraft(words.modelId, undefined, 'A'))?.prompt).toBe(words.prompt);
    expect(await pendingSignupDraft('A', words.modelId, current)).toBeNull();
});

test.each(['edit', 'discard', 'submission'] as const)('after a failed restore, %s prevents resurrection on restart', async intent => {
    const write = jest.spyOn(appCache, 'write').mockResolvedValueOnce();
    const draft = (await restoreSignupDraft(words.modelId, 'A', current))!;
    expect(await pendingSignupDraft('A', words.modelId, current)).toEqual(words);
    if (intent === 'edit') await saveDraft({ ...draft, prompt: 'New words' }, undefined, 'A', undefined, current);
    else if (intent === 'submission') await retireSignupDraft('A', current);
    else {
        // Discard retires the arrival even when the ordinary draft cannot be cleared.
        write.mockRejectedValueOnce(new Error('disk full'));
        await clearDraft(undefined, 'A', undefined, current).catch(() => undefined);
    }
    resetSignupArrival(); await claimSignupDraft('A', current);
    expect(await restoreSignupDraft(words.modelId, 'A', current)).toBeNull();
    if (intent === 'edit') expect((await loadDraft(words.modelId, undefined, 'A'))?.prompt).toBe('New words');
});

test('a stale save or clear cannot retire the new session arrival', async () => {
    const draft = { v: 1 as const, modelId: words.modelId, prompt: 'Old task words', duration: null, aspect: null, count: 1, seed: '', negative: '' };
    await saveDraft(draft, undefined, 'A', undefined, () => false);
    await clearDraft(undefined, 'A', undefined, () => false);
    expect(await pendingSignupDraft('A', words.modelId, current)).toEqual(words);
});

test('an empty autosave of a form that never showed the arrival preserves the kept words', async () => {
    const empty = { v: 1 as const, modelId: words.modelId, prompt: '', duration: null, aspect: null, count: 1, seed: '', negative: '' };
    await saveDraft(empty, undefined, 'A', undefined, current);
    resetSignupArrival(); await claimSignupDraft('A', current);
    expect(await pendingSignupDraft('A', words.modelId, current)).toEqual(words);
    expect(await loadDraft(words.modelId, undefined, 'A')).toBeNull();
});

test('emptying a displayed arrival after a failed restore retires it, but merely reading it does not', async () => {
    jest.spyOn(appCache, 'write').mockResolvedValueOnce();
    const draft = (await restoreSignupDraft(words.modelId, 'A', current))!;
    await saveDraft({ ...draft, prompt: '' }, undefined, 'A', undefined, current);
    expect(await pendingSignupDraft('A', words.modelId, current)).toEqual(words);
    await saveDraft({ ...draft, prompt: '' }, undefined, 'A', undefined, current, true);
    resetSignupArrival(); await claimSignupDraft('A', current);
    expect(await pendingSignupDraft('A', words.modelId, current)).toBeNull();
});

const synced = () => ({ kind: 'ok', favourites: [], draft: null, draftUpdatedAt: null }) as never;
const typed = { v: 1 as const, modelId: words.modelId, prompt: 'Words typed by A', duration: null, aspect: null, count: 1, seed: '', negative: '' };

test.each(['save', 'clear'] as const)('a session that changes during a local %s sends nothing to the account copy', async intent => {
    jest.mocked(fetchLibrarySync).mockResolvedValue(synced());
    await loadDraft(words.modelId, undefined, 'A', api as never);
    api.request.mockClear();
    let same = true;
    const write = appCache.write.bind(appCache);
    jest.spyOn(appCache, 'write').mockImplementation(async (...args: Parameters<typeof appCache.write>) => { await write(...args); same = false; });
    if (intent === 'save') await saveDraft(typed, undefined, 'A', api as never, () => same);
    else await clearDraft(undefined, 'A', api as never, () => same);
    expect(api.request).not.toHaveBeenCalled();
});

test('restoring an arrival connects the account copy, so a discard on a fresh launch clears it too', async () => {
    await bindCacheUser('B');
    jest.mocked(fetchLibrarySync).mockResolvedValue({ kind: 'unavailable' });
    await loadDraft(words.modelId, undefined, 'B', api as never); // nothing known about A's account copy yet
    await bindCacheUser('A');
    jest.mocked(fetchLibrarySync).mockReset().mockResolvedValue(synced());
    const shown = await restoreSignupDraft(words.modelId, 'A', current, undefined, api as never);
    expect(shown?.prompt).toBe(words.prompt);
    expect(fetchLibrarySync).toHaveBeenCalledTimes(1);
    api.request.mockClear();
    await clearDraft(undefined, 'A', api as never, current);
    expect(api.request).toHaveBeenCalledWith('/api/v1/library-sync/draft', expect.objectContaining({ method: 'DELETE' }), expect.objectContaining({ owner: 'A' }));
});

const copy = (path: string, init?: { method?: string }) => init?.method === 'PUT';
const kept = () => pendingSignupDraft('A', words.modelId, current);

test('the account copy gets the arrival before the record is let go', async () => {
    jest.mocked(fetchLibrarySync).mockResolvedValue(synced());
    const order: string[] = [];
    const client = { request: jest.fn(async (path: string, init?: { method?: string }) => { if (copy(path, init)) order.push((await kept()) ? 'push-with-record' : 'push-after-removal'); return {}; }) };
    await restoreSignupDraft(words.modelId, 'A', current, undefined, client as never);
    expect(order).toEqual(['push-with-record']);
    expect(await kept()).toBeNull();
});

test.each(['push fails', 'account unreachable'] as const)('when the %s the arrival stays, through the autosave too, until the words change', async failure => {
    jest.mocked(fetchLibrarySync).mockResolvedValue(failure === 'push fails' ? synced() : ({ kind: 'unavailable' } as never));
    const client = { request: jest.fn(async () => { throw new Error('offline'); }) };
    const shown = (await restoreSignupDraft(words.modelId, 'A', current, undefined, client as never))!;
    await saveDraft(shown, undefined, 'A', client as never, current, true);
    expect(await kept()).toEqual(words);
    await saveDraft({ ...shown, prompt: 'Newer words' }, undefined, 'A', client as never, current, true);
    expect(await kept()).toBeNull();
});

test('with library sync switched off the record is let go once the phone has the words', async () => {
    jest.mocked(fetchLibrarySync).mockResolvedValue({ kind: 'unavailable', off: true } as never);
    await restoreSignupDraft(words.modelId, 'A', current, undefined, api as never);
    expect(await kept()).toBeNull();
});


test('retirement completes promptly but still removes the approved record after a stalled queue frees', async () => {
    const stalled = createMemoryStorage();
    let release!: (value: null) => void;
    stalled.get = () => new Promise(resolve => { release = resolve; });
    const reading = readSignupDraft(stalled);
    await Promise.resolve(); await Promise.resolve();
    jest.useFakeTimers();
    try {
        let done = false;
        const pending = kept(); // already queued ahead of removal must not apply stale words either
        const retirement = retireSignupDraft('A', current).then(() => { done = true; });
        await jest.advanceTimersByTimeAsync(151); expect(done).toBe(true);
        release(null); await reading; await retirement;
        expect(await pending).toBeNull();
        expect(await kept()).toBeNull();
    } finally { release(null); await reading; jest.useRealTimers(); }
});


test.each(['save', 'clear'] as const)('%s completes while an approved retirement is queued, then removes it', async operation => {
    const stalled = createMemoryStorage();
    let release!: (value: null) => void;
    stalled.get = () => new Promise(resolve => { release = resolve; });
    const reading = readSignupDraft(stalled);
    await Promise.resolve(); await Promise.resolve();
    jest.useFakeTimers();
    try {
        let done = false;
        const work = (operation === 'save' ? saveDraft(typed, undefined, 'A', undefined, current) : clearDraft(undefined, 'A', undefined, current)).then(() => { done = true; });
        await jest.advanceTimersByTimeAsync(1000); expect(done).toBe(true);
        release(null); await reading; await work;
        expect(await kept()).toBeNull();
    } finally { release(null); jest.useRealTimers(); }
});


test.each([true, false])('approval with a lost answer adopts only its own stored draft (%s)', async landed => {
    await resolveSignupRecord('A', true, current, 'decision-revision');
    jest.mocked(fetchLibrarySync).mockResolvedValue(synced());
    const client = { request: jest.fn().mockRejectedValueOnce(new Error('lost answer')).mockRejectedValue({ status: 409, code: 'draft_conflict' }) };
    const shown = (await restoreSignupDraft(words.modelId, 'A', current, undefined, client as never))!;
    jest.mocked(fetchLibrarySync).mockResolvedValue({ kind: 'ok', favourites: [], draft: toSharedDraft({ ...shown, prompt: landed ? shown.prompt : 'Other device words' }), draftUpdatedAt: Date.now(), draftRevision: 'landed-revision' });
    await saveDraft(shown, undefined, 'A', client as never, current, true);
    expect(fetchLibrarySync).toHaveBeenCalledWith(client, expect.objectContaining({ owner: 'A' }));
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.signupConflict).toBe(landed ? undefined : true);
    if (landed) {
        expect(await kept()).toBeNull();
        client.request.mockResolvedValue({ draft_updated_at: 'next-revision' });
        await saveDraft({ ...shown, prompt: 'Next edit' }, undefined, 'A', client as never, current, true, true);
        expect(JSON.parse(client.request.mock.calls.at(-1)![1].body).base).toBe('landed-revision');
    }
});

test.each(['silent', 'reject'])('an unconfirmed %s protection write prevents the account PUT', async failure => {
    jest.mocked(fetchLibrarySync).mockResolvedValue(synced());
    const client = { request: jest.fn().mockResolvedValue({}) };
    const write = jest.spyOn(appCache, 'write');
    if (failure === 'silent') write.mockResolvedValue(); else write.mockRejectedValue(new Error('disk'));
    expect((await restoreSignupDraft(words.modelId, 'A', current, undefined, client as never))?.prompt).toBe(words.prompt);
    expect(client.request).not.toHaveBeenCalled();
    expect(await kept()).toEqual(words);
});

test('a timed-out arrival read is reused on the next save despite a newly busy queue', async () => {
    jest.mocked(fetchLibrarySync).mockResolvedValue(synced());
    const client = { request: jest.fn().mockResolvedValue({ draft_updated_at: 'stored-revision' }) };
    await loadDraft(words.modelId, undefined, 'A', client as never);
    const draft = { ...typed, prompt: words.prompt };
    const stalled = createMemoryStorage();
    let release!: (value: null) => void;
    stalled.get = () => new Promise(resolve => { release = resolve; });
    const reading = readSignupDraft(stalled);
    await Promise.resolve(); await Promise.resolve();
    jest.useFakeTimers();
    try {
        const first = saveDraft(draft, undefined, 'A', client as never, current);
        await jest.advanceTimersByTimeAsync(1000); await first;
        expect(client.request).not.toHaveBeenCalled();
        release(null); await reading;
        expect(await kept()).toEqual(words);
        const busyAgain = readSignupDraft(stalled);
        await Promise.resolve(); await Promise.resolve();
        const second = saveDraft(draft, undefined, 'A', client as never, current);
        await jest.advanceTimersByTimeAsync(1000);
        expect(client.request).toHaveBeenCalledTimes(1);
        release(null); await busyAgain; await second;
    } finally { release(null); jest.useRealTimers(); }
});

test('a protected phone draft for another model does not hide the account draft', async () => {
    await appCache.write(POLICIES.createDraft, { ...typed, signupConflict: true }, 'A');
    const theirs = { ...typed, modelId: 'wan-2.5-kie', prompt: 'Account video words' };
    jest.mocked(fetchLibrarySync).mockResolvedValue({ kind: 'ok', favourites: [], draft: toSharedDraft(theirs), draftUpdatedAt: 1, draftRevision: 'video-revision' });
    expect(await loadDraft(theirs.modelId, undefined, 'A', api as never)).toMatchObject(theirs);
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.signupConflict).toBe(true);
});

test.each(['save', 'restore'] as const)('an unreadable protected phone draft blocks automatic %s', async operation => {
    const protectedDraft = { ...typed, prompt: words.prompt, signupConflict: true };
    await appCache.write(POLICIES.createDraft, protectedDraft, 'A');
    const write = jest.spyOn(appCache, 'write');
    jest.spyOn(appCache, 'read').mockRejectedValue(new Error('disk read'));
    jest.spyOn(appCache, 'readChecked').mockResolvedValue({ state: 'error' });
    const client = { request: jest.fn() };
    if (operation === 'save') await saveDraft(typed, undefined, 'A', client as never, current);
    else expect(await restoreSignupDraft(words.modelId, 'A', current, undefined, client as never)).toBeNull();
    expect(write).not.toHaveBeenCalled(); expect(client.request).not.toHaveBeenCalled();
});

test('an approval conflict recognizes its stored words without an in-memory lost send', async () => {
    await resolveSignupRecord('A', true, current, 'decision-revision');
    resetSignupArrival();
    const arrival = { ...typed, prompt: words.prompt };
    jest.mocked(fetchLibrarySync).mockReset().mockResolvedValue({ kind: 'ok', favourites: [], draft: toSharedDraft(arrival), draftUpdatedAt: Date.now(), draftRevision: 'landed-revision' });
    const client = { request: jest.fn().mockRejectedValue({ status: 409, code: 'draft_conflict' }) };
    await restoreSignupDraft(words.modelId, 'A', current, undefined, client as never);
    expect(fetchLibrarySync).toHaveBeenCalledTimes(2);
    expect(client.request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(client.request.mock.calls[0][1].body).base).toBe('decision-revision');
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.signupConflict).toBeUndefined();
    expect(await kept()).toBeNull();
    client.request.mockResolvedValue({ draft_updated_at: 'next-revision' });
    await saveDraft(typed, undefined, 'A', client as never, current, true, true);
    expect(JSON.parse(client.request.mock.calls.at(-1)![1].body).base).toBe('landed-revision');
});
