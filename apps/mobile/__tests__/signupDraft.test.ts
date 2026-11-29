import { appCache } from '../src/lib/appCache';
import { saveDraft } from '../src/lib/createDraftStore';
import {
    SIGNUP_DRAFT_SLOT,
    SIGNUP_DRAFT_TTL_MS,
    firstRunEnabled,
    forgetSignupDraft,
    markSignupArrivalOpened,
    readSignupDraft,
    resetSignupArrival,
    signupArrival,
    signupArrived,
    writeSignupDraft,
} from '../src/lib/signupDraft';
import { claimSignupDraft } from '../src/lib/signupClaim';
import { GENERATION_PROMPT_MAX } from '../src/lib/promptLimits';

const mockDisk = new Map<string, string>();
jest.mock('../src/lib/appCache', () => ({
    appCache: {},
    subscribeCacheUser: jest.fn(() => () => undefined),
    getCacheUser: jest.fn(),
    appStorage: {
        get: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
        set: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
        remove: jest.fn(async (key: string) => { mockDisk.delete(key); }),
        keys: jest.fn(async () => [...mockDisk.keys()]),
    },
}));
jest.mock('../src/lib/createDraftStore', () => ({ saveDraft: jest.fn(async () => undefined) }));
const { appStorage } = jest.requireMock('../src/lib/appCache') as { appStorage: { remove: jest.Mock } };

const draft = { kind: 'image', modelId: 'flux-schnell', prompt: 'A red kite over the sea' } as const;
const current = () => true;
const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;

beforeEach(() => {
    mockDisk.clear();
    jest.clearAllMocks();
    resetSignupArrival();
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
});
afterAll(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });

test('the switch is off unless it is exactly "true"', () => {
    for (const value of ['', '1', 'TRUE', 'false']) expect(firstRunEnabled(value)).toBe(false);
    delete process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    expect(firstRunEnabled()).toBe(false);
    expect(firstRunEnabled('true')).toBe(true);
});

test('keeps only the kind, model id, prompt and the time it was written', async () => {
    await expect(writeSignupDraft({ ...draft, seed: '7', sources: ['key'] } as never, undefined, 1000)).resolves.toBe(true);
    expect(JSON.parse(mockDisk.get(SIGNUP_DRAFT_SLOT)!)).toEqual({ version: 1, ...draft, at: 1000 });
    await expect(readSignupDraft(undefined, 1000)).resolves.toEqual(draft);
});

test('is read outside the cache prefix, so signing in does not wipe it', () => {
    expect(SIGNUP_DRAFT_SLOT.startsWith('veyrnox.cache.')).toBe(false);
});

test.each([
    { ...draft, kind: 'audio' },
    { ...draft, modelId: 'a b' },
    { ...draft, modelId: '' },
    { ...draft, prompt: '   ' },
    { ...draft, prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1) },
])('refuses to write an unusable draft', async (bad) => {
    await expect(writeSignupDraft(bad as never)).resolves.toBe(false);
    expect(mockDisk.size).toBe(0);
});

test.each(['{bad', '[]', 'null', '{"version":2}', JSON.stringify({ version: 1, ...draft }), JSON.stringify({ version: 1, ...draft, prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1), at: 0 })])('removes a malformed record: %s', async (raw) => {
    mockDisk.set(SIGNUP_DRAFT_SLOT, raw);
    await expect(readSignupDraft(undefined, 0)).resolves.toBeNull();
    expect(mockDisk.size).toBe(0);
});

test('expires after 24 hours', async () => {
    expect(SIGNUP_DRAFT_TTL_MS).toBe(24 * 60 * 60 * 1000);
    await writeSignupDraft(draft, undefined, 1000);
    await expect(readSignupDraft(undefined, 1000 + SIGNUP_DRAFT_TTL_MS)).resolves.toEqual(draft);
    await expect(readSignupDraft(undefined, 1001 + SIGNUP_DRAFT_TTL_MS)).resolves.toBeNull();
    expect(mockDisk.size).toBe(0);
});

test('the first account takes it into its own Create draft; a second account gets nothing', async () => {
    await writeSignupDraft(draft);
    await claimSignupDraft('account-a', current);
    expect(mockDisk.size).toBe(0);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft).toHaveBeenCalledWith(
        { v: expect.any(Number), modelId: draft.modelId, prompt: draft.prompt, duration: null, aspect: null, count: 1, seed: '', negative: '' },
        appCache,
        'account-a',
    );
    expect(signupArrival('account-a')).toEqual({ modelId: draft.modelId });
    expect(signupArrived('account-a')).toBe(true);

    await claimSignupDraft('account-b', current);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(signupArrival('account-b')).toBeNull();
    expect(signupArrived('account-b')).toBe(false);
});

test('two claims at once hand it over once, and the screen is opened once', async () => {
    await writeSignupDraft(draft);
    await Promise.all([claimSignupDraft('account-a', current), claimSignupDraft('account-a', current)]);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    markSignupArrivalOpened('account-a');
    expect(signupArrival('account-a')).toBeNull();
    // The account still counts as having arrived with words, so first-run questions do not cover Create this launch.
    expect(signupArrived('account-a')).toBe(true);
});

test('nothing is handed over when the draft cannot be removed first', async () => {
    await writeSignupDraft(draft);
    appStorage.remove.mockRejectedValueOnce(new Error('disk'));
    await claimSignupDraft('account-a', current);
    expect(saveDraft).not.toHaveBeenCalled();
    expect(signupArrival('account-a')).toBeNull();
});

test('a session that changed while reading writes nothing', async () => {
    await writeSignupDraft(draft);
    await claimSignupDraft('account-a', () => false);
    expect(saveDraft).not.toHaveBeenCalled();
    expect(mockDisk.size).toBe(0);
});

test('with the switch off nothing is read or handed over', async () => {
    await writeSignupDraft(draft);
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'false';
    await claimSignupDraft('account-a', current);
    expect(saveDraft).not.toHaveBeenCalled();
    expect(signupArrival('account-a')).toBeNull();
});

test('forgetting removes the draft and the pending arrival, and never throws', async () => {
    await writeSignupDraft(draft);
    await claimSignupDraft('account-a', current);
    await writeSignupDraft(draft);
    await forgetSignupDraft();
    expect(mockDisk.size).toBe(0);
    expect(signupArrived('account-a')).toBe(false);
    appStorage.remove.mockRejectedValueOnce(new Error('disk'));
    await expect(forgetSignupDraft()).resolves.toBeUndefined();
});
