import { createMemoryStorage, createCache, POLICIES } from '../src/lib/cache';
import type { ApiClient } from '../src/lib/api';
import { createDraftToKeep } from '../src/lib/createDraftStore';
import { claimSignupRecord, forgetSignupDraft, writeSignupDraft } from '../src/lib/signupDraft';
import { SAVED_DRAFT_VERSION } from '../src/lib/createOptions';

const draft = (modelId: string, prompt: string) => ({ v: SAVED_DRAFT_VERSION, modelId, prompt, duration: null, aspect: null, count: 1, seed: '', negative: '' });
const shared = (modelId: string, prompt: string) => ({ v: 1, modelId, prompt, duration: null, aspect: null, count: 1, seed: '', negative: '', voice: '' });
const account = (body: unknown) => ({ request: jest.fn(async () => body) }) as unknown as ApiClient;
const failing = (error: unknown) => ({ request: jest.fn(async () => { throw error; }) }) as unknown as ApiClient;
const none = () => account({ favourites: [], draft: null, draft_updated_at: null });
const phone = async (value?: unknown) => {
    const cache = createCache(createMemoryStorage());
    if (value !== undefined) await cache.write(POLICIES.createDraft, value as never, 'A');
    return cache;
};

test('nothing saved, an emptied draft, or sync switched off: the example may be filled in', async () => {
    expect(await createDraftToKeep('A', none(), await phone())).toBeNull();
    expect(await createDraftToKeep('A', none(), await phone(null))).toBeNull();
    expect(await createDraftToKeep('A', none(), await phone(draft('m1', '  ')))).toBeNull();
    expect(await createDraftToKeep('A', failing({ status: 404 }), await phone())).toBeNull();
});

const theirs = (modelId: string) => account({ favourites: [], draft: shared(modelId, 'Theirs'), draft_updated_at: '2999-01-01T00:00:00Z' });

test('one readable copy, or two of the same draft, names the form that shows it', async () => {
    expect(await createDraftToKeep('A', none(), await phone(draft('m1', 'Mine')))).toEqual({ modelId: 'm1' });
    expect(await createDraftToKeep('A', theirs('m2'), await phone())).toEqual({ modelId: 'm2' });
    expect(await createDraftToKeep('A', theirs('m1'), await phone(draft('m1', 'Theirs')))).toEqual({ modelId: 'm1' });
});

test('two different copies name no form: opening one autosaves it over the other', async () => {
    expect(await createDraftToKeep('A', theirs('m1'), await phone(draft('m1', 'Mine')))).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', theirs('m2'), await phone(draft('m1', 'Mine')))).toEqual({ modelId: null });
});

test('an account draft of a version this app does not read is unreadable, alone or beside the same model', async () => {
    const newer = account({ favourites: [], draft: { ...shared('m1', 'Mine'), v: 2 }, draft_updated_at: null });
    expect(await createDraftToKeep('A', newer, await phone())).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', newer, await phone(draft('m1', 'Mine')))).toEqual({ modelId: null });
});

test('a readable copy beside an unreadable one names no form', async () => {
    const odd = account({ favourites: [], draft: 'odd', draft_updated_at: null });
    expect(await createDraftToKeep('A', odd, await phone(draft('m1', 'Mine')))).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', account({ favourites: [], draft: { v: 9 }, draft_updated_at: null }), await phone(draft('m1', 'Mine')))).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', failing(new Error('offline')), await phone(draft('m1', 'Mine')))).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', theirs('m2'), await phone({ v: 99, modelId: 'm1' }))).toEqual({ modelId: null });
});

test('a draft kept after a sign-up conflict is the one opened, even beside a newer account draft', async () => {
    const kept = { ...draft('m1', 'Mine'), signupConflict: true };
    expect(await createDraftToKeep('A', none(), await phone(kept))).toEqual({ modelId: 'm1' });
    expect(await createDraftToKeep('A', theirs('m2'), await phone(kept))).toEqual({ modelId: 'm1' });
});

describe('words kept before sign-up', () => {
    const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    beforeEach(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true'; });
    afterEach(async () => { await forgetSignupDraft(); process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });
    test('count as a draft for their account, not for another', async () => {
        await writeSignupDraft({ kind: 'image', modelId: 'm3', prompt: 'Before sign-up' });
        expect(await createDraftToKeep('A', none(), await phone())).toEqual({ modelId: null });
        await claimSignupRecord('A', () => true);
        expect(await createDraftToKeep('A', none(), await phone())).toEqual({ modelId: null });
        expect(await createDraftToKeep('B', none(), await phone())).toBeNull();
    });
});

test('a copy that cannot be read or understood counts as one, so nothing replaces it', async () => {
    expect(await createDraftToKeep('A', failing(new Error('offline')), await phone())).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', account({ favourites: [], draft: 'odd', draft_updated_at: null }), await phone())).toEqual({ modelId: null });
    expect(await createDraftToKeep('A', none(), await phone({ v: 99, modelId: 'm1' }))).toEqual({ modelId: null });
    const broken = { read: async () => { throw new Error('disk'); }, write: async () => undefined } as never;
    expect(await createDraftToKeep('A', none(), broken)).toEqual({ modelId: null });
});

test('another account\'s phone draft is not this account\'s', async () => {
    expect(await createDraftToKeep('B', none(), await phone(draft('m1', 'Mine')))).toBeNull();
});
