import { ApiError, type ApiClient } from '../src/lib/api';
import { clearDraft, loadDraft, saveDraft } from '../src/lib/createDraftStore';
import { rememberWords } from '../src/lib/draftWords';
import { fetchLibrarySync } from '../src/lib/librarySync';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { SAVED_DRAFT_VERSION, type CreateDraft } from '../src/lib/createOptions';

// ADR-0340 amendment: the phone states which account draft it last read, so a newer one is never overwritten.
const draft = (prompt: string): CreateDraft => ({ v: SAVED_DRAFT_VERSION, modelId: 'veo-3', prompt, duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '', audioSeconds: '', cinemaOn: false, characterOn: false });
const shared = (prompt: string) => ({ v: 1, modelId: 'veo-3', prompt, duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '' });
const R1 = '2026-11-29T10:00:00.123456+00:00';

// A stand-in account: applies the same precondition the database does.
function account(prompt: string | null = null, rev: string | null = null) {
    let n = 0;
    const state = {
        draft: prompt === null ? null : (shared(prompt) as Record<string, unknown> | null), rev, loseNext: false,
        sent: [] as Record<string, unknown>[], options: [] as unknown[], reads: [] as unknown[],
        elsewhere(next: string) { state.draft = shared(next); state.rev = `other-${++n}`; },
        request: async (_path: string, init?: RequestInit, options?: unknown) => {
            if (!init) { state.reads.push(options); return { favourites: [], draft: state.draft, draft_updated_at: state.rev }; }
            const body = init.body ? JSON.parse(String(init.body)) : {};
            state.sent.push(body);
            state.options.push(options);
            // As the server does, an aspect it does not know is stored as none.
            const next = body.draft ? { ...body.draft, aspect: body.draft.aspect === '4:3' ? null : body.draft.aspect } : null;
            const had = state.draft !== null;
            const same = next ? next.prompt === state.draft?.prompt : state.draft === null;
            if ('base' in body && !same && state.rev !== null && body.base !== state.rev) throw new ApiError(409, 'draft_conflict');
            // A delete keeps a revision for the empty account, as 0628 does.
            if (!same) { state.draft = next; state.rev = next || had ? `rev-${++n}` : null; }
            if (state.loseNext) { state.loseNext = false; throw new ApiError(0, 'network'); }
            return { ok: true, draft_updated_at: state.rev };
        },
    };
    return state as typeof state & Pick<ApiClient, 'request'>;
}
const fresh = () => createCache(createMemoryStorage());

test('saves carry the revision last read, then the one the save returned', async () => {
    const cache = fresh(), a = account('account words', R1);
    await loadDraft('veo-3', cache, 'u1', a);
    await saveDraft(draft('one'), cache, 'u1', a);
    await clearDraft(cache, 'u1', a);
    expect(a.sent.map((s) => s.base)).toEqual([R1, 'rev-1']);
});

test('a newer account draft is kept; the phone keeps its own copy', async () => {
    const cache = fresh(), a = account('account words', R1);
    await loadDraft('veo-3', cache, 'u1', a);
    a.elsewhere('from the web');
    await saveDraft(draft('from the phone'), cache, 'u1', a);
    await saveDraft(draft('more typing'), cache, 'u1', a);
    expect(a.draft?.prompt).toBe('from the web');
    expect((await loadDraft('veo-3', cache, 'u1'))?.prompt).toBe('more typing');
    await clearDraft(cache, 'u1', a);
    expect(a.draft?.prompt).toBe('from the web');
});

test('reading favourites does not move the revision the draft was made from', async () => {
    const cache = fresh(), a = account('account words', R1);
    await loadDraft('veo-3', cache, 'u1', a);
    a.elsewhere('from the web');
    await fetchLibrarySync(a); // the Library tab
    await saveDraft(draft('from the phone'), cache, 'u1', a);
    expect(a.draft?.prompt).toBe('from the web');
});

test('saves made while one is in flight wait for its revision', async () => {
    const cache = fresh(), a = account();
    await loadDraft('veo-3', cache, 'u1', a);
    await Promise.all([saveDraft(draft('one'), cache, 'u1', a), saveDraft(draft('two'), cache, 'u1', a)]);
    expect(a.draft?.prompt).toBe('two');
});

test('a save whose answer was lost does not stop later saves, unless the account changed since', async () => {
    const cache = fresh(), a = account();
    await loadDraft('veo-3', cache, 'u1', a);
    a.loseNext = true;
    await saveDraft(draft('one'), cache, 'u1', a);
    await saveDraft(draft('two'), cache, 'u1', a);
    expect(a.draft?.prompt).toBe('two');
    a.loseNext = true;
    await saveDraft(draft('three'), cache, 'u1', a);
    a.elsewhere('from the web');
    await saveDraft(draft('four'), cache, 'u1', a);
    expect(a.draft?.prompt).toBe('from the web');
});

test('writes are tied to the account that made them and limited in time', async () => {
    const cache = fresh(), a = account();
    await loadDraft('veo-3', cache, 'u1', a);
    await saveDraft(draft('one'), cache, 'u1', a);
    expect(a.options).toEqual([{ owner: 'u1', timeoutMs: 10_000 }]);
});

test('a lost answer is recognised even when the server dropped the aspect', async () => {
    const cache = fresh(), a = account();
    await loadDraft('veo-3', cache, 'u1', a);
    a.loseNext = true;
    await saveDraft({ ...draft('one'), aspect: '4:3' }, cache, 'u1', a);
    await saveDraft(draft('two'), cache, 'u1', a);
    expect(a.draft?.prompt).toBe('two');
});

test('a draft from elsewhere without a duration is not taken for our own lost save', async () => {
    const cache = fresh(), a = account();
    await loadDraft('veo-3', cache, 'u1', a);
    a.loseNext = true;
    await saveDraft(draft('one'), cache, 'u1', a);
    a.elsewhere('one');
    a.draft = { ...a.draft, duration: null };
    await saveDraft(draft('two'), cache, 'u1', a);
    expect(a.draft?.duration).toBeNull();
    expect(a.draft?.prompt).toBe('one');
});

test('a delete whose answer was lost does not stop later saves; the recovery read is limited in time', async () => {
    const cache = fresh(), a = account();
    await loadDraft('veo-3', cache, 'u1', a);
    await saveDraft(draft('one'), cache, 'u1', a);
    a.loseNext = true;
    await clearDraft(cache, 'u1', a);
    await saveDraft(draft('two'), cache, 'u1', a);
    expect(a.draft?.prompt).toBe('two');
    expect(a.reads.at(-1)).toEqual({ owner: 'u1', timeoutMs: 10_000 });
});

const onAccount = (a: ReturnType<typeof account>, prompt: string, modelId = 'veo-3') => { a.elsewhere(prompt); a.draft = { ...shared(prompt), modelId }; };
const empty = draft('');
const saveForm = (d: CreateDraft, cache: ReturnType<typeof createCache>, a: ReturnType<typeof account>, form: Set<string>) =>
    saveDraft(d, cache, 'u1', a, undefined, false, false, undefined, form);

test('an empty form that never held words keeps the phone and account drafts', async () => {
    const cache = createCache(createMemoryStorage()), a = account(), form = new Set<string>();
    await saveDraft(draft('words A'), cache, 'u1');
    onAccount(a, 'words B', 'other-model');
    rememberWords(form, await loadDraft('other', cache, 'u1', a));
    await saveForm(empty, cache, a, new Set<string>());
    expect(a.sent).toEqual([]);
    expect((await loadDraft('veo-3', cache, 'u1'))?.prompt).toBe('words A');
});

test('erasing a cached draft keeps a different draft that is on the account', async () => {
    const cache = createCache(createMemoryStorage()), a = account(), form = new Set<string>();
    await saveDraft(draft('words A'), cache, 'u1');
    onAccount(a, 'words B', 'other-model');
    rememberWords(form, await loadDraft('veo-3', cache, 'u1', a));
    await saveForm(empty, cache, a, form);
    expect(a.sent).toEqual([]);
    expect(a.draft?.prompt).toBe('words B');
});

test('one form cannot erase a draft that only another form showed', async () => {
    const cache = createCache(createMemoryStorage()), a = account(), first = new Set<string>(), second = new Set<string>();
    await saveDraft(draft('words A'), cache, 'u1');
    rememberWords(first, await loadDraft('veo-3', cache, 'u1', a));
    onAccount(a, 'words B', 'other-model');
    rememberWords(second, await loadDraft('other-model', cache, 'u1', a));
    await saveForm(empty, cache, a, first);
    expect(a.draft?.prompt).toBe('words B');
});

test('erasing removes the draft this form saved, even when the answer to that save was lost', async () => {
    const cache = createCache(createMemoryStorage()), a = account('words B', R1), form = new Set<string>();
    rememberWords(form, await loadDraft('veo-3', cache, 'u1', a));
    form.clear();
    a.loseNext = true;
    await saveForm(draft('words A'), cache, a, form);
    await saveForm(empty, cache, a, form);
    expect(a.draft).toBeNull();
});
