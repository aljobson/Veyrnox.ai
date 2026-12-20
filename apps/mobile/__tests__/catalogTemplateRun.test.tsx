import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import CatalogTemplateScreen from '../src/app/(app)/create/catalog-template';
import { resetCatalogTemplateRuns } from '../src/lib/catalogTemplateRuns';
import { ApiError } from '../src/lib/api';
import { plural, t } from '../src/lib/i18n';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockPost = jest.fn(), mockJob = jest.fn(), mockAsset = jest.fn(), mockUpload = jest.fn(), mockPick = jest.fn();
const mockApi = { stream: jest.fn(), getBalance: jest.fn(), request: jest.fn(async (path: string, init?: any) => {
    if (path.endsWith('/generations')) return mockPost(JSON.parse(init.body));
    if (path.endsWith('/asset')) return mockAsset();
    return mockJob();
}) };
let mockOwner = 'owner';
const mockSubscribers = new Set<() => void>();
const switchAccount = (owner: string) => { mockOwner = owner; mockSubscribers.forEach(listener => listener()); };
let mockParams: Record<string, string> = {};
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams, useRouter: () => mockRouter }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: () => mockPick(), UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } }));
jest.mock('../src/lib/uploads', () => ({ uploadSource: (...args: unknown[]) => mockUpload(...args) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockOwner, subscribeCacheUser: (cb: () => void) => { mockSubscribers.add(cb); return () => mockSubscribers.delete(cb); } }));
jest.mock('../src/lib/celebrate', () => ({ captureCelebrationAccount: () => ({}), isCelebrationAccountCurrent: () => false, celebrateOutput: jest.fn(), noteLocalSubmission: jest.fn(), noteFailedOutput: jest.fn() }));
jest.mock('../src/lib/analytics/generations', () => ({ noteGenerationSubmitted: jest.fn(), noteGenerationFinished: jest.fn() }));
jest.mock('../src/lib/notificationPrimer', () => ({ markNotificationPrimerPending: jest.fn(async () => {}) }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {}, hasAgreed: async () => true } }));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: ({ url }: { url: string }) => require('react').createElement(require('react-native').View, { testID: `media:${url}` }) }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('expo-crypto', () => { let count = 0; return { randomUUID: () => `key-${++count}` }; });
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator];

let root: Root;
const button = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0];
const checkbox = () => root.container.queryAll(n => n.props.accessibilityRole === 'checkbox' && typeof n.props.onClick === 'function')[0];
const text = (message: string) => root.container.queryAll(n => n.children.includes(message));
const media = () => root.container.queryAll(n => n.props.testID === 'media:https://asset');
const generateLabel = () => t('crunTemplates.run.generate', { credits: 40 });
async function click(control: any) { await act(async () => control.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
async function tick(ms: number) { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); }
async function open() { root = createRoot(); await act(async () => root.render(<CatalogTemplateScreen />)); }
async function leave() { await act(async () => root.unmount()); }
async function ready() { await click(button(t('crunTemplates.run.images'))); await click(checkbox()); }
const job = (state: string, extra: object = {}) => ({ state, credits: 40, model_id: 'catalog-template', refunded: false, ...extra });
const posted = () => mockPost.mock.calls.map(call => call[0]);

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); mockOwner = 'owner'; mockSubscribers.clear();
    resetCatalogTemplateRuns();
    mockParams = { provider: 'kling', catalogId: 'kling:1', name: 'Hug', min: '1', max: '1', credits: '40', prices: '[]', guidance: '[]' };
    mockPick.mockReset().mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', fileSize: 10, mimeType: 'image/jpeg', fileName: 'a.jpg' }] });
    mockUpload.mockReset().mockResolvedValue('uploads/a');
    mockPost.mockReset().mockResolvedValue({ job_id: 'job-1' });
    mockJob.mockReset().mockResolvedValue(job('running'));
    mockAsset.mockReset().mockResolvedValue({ url: 'https://asset', mime_type: 'video/mp4' });
    mockApi.getBalance.mockReset().mockResolvedValue({ balance: 60, free_credits: 0, free_expires_at: null });
    await open();
});
afterEach(async () => { await leave(); jest.useRealTimers(); });

test('shows the job running, then the finished video in place, with the Library button throughout', async () => {
    await ready(); await click(button(generateLabel()));
    expect(posted()).toEqual([expect.objectContaining({ model_id: 'catalog-template', confirmed_credits: 40, max_charge_credits: 40, consent: true,
        source_keys: [{ slot: 'image', key: 'uploads/a' }], catalog_template: { provider: 'kling', catalog_id: 'kling:1' } })]);
    expect(text(t('crunTemplates.run.submitted')).length).toBeGreaterThan(0);
    expect(text(t('job.running')).length).toBeGreaterThan(0);
    expect(button(t('crunTemplates.run.library'))).toBeDefined();
    mockJob.mockResolvedValue(job('succeeded'));
    await tick(30_000);
    expect(media().length).toBeGreaterThan(0);
    expect(text(t('crunTemplates.run.submitted'))).toHaveLength(0);
    await click(button(t('crunTemplates.run.library')));
    expect(mockRouter.replace).toHaveBeenCalledWith('/library');
});

test('says Credits were returned only when the job reports refunded', async () => {
    mockJob.mockResolvedValue(job('failed'));
    await ready(); await click(button(generateLabel())); await tick(1000);
    expect(text(plural('library.refunded', 40))).toHaveLength(0);
    expect(text(t('library.status.failed')).length).toBeGreaterThan(0);
    mockJob.mockResolvedValue(job('failed', { refunded: true }));
    await tick(30_000);
    expect(text(plural('library.refunded', 40)).length).toBeGreaterThan(0);
});

test('Try again after a failure returns to the form and submits nothing', async () => {
    mockJob.mockResolvedValue(job('failed', { refunded: true }));
    await ready(); await click(button(generateLabel())); await tick(1000);
    await click(button(t('recovery.retry')));
    expect(button(generateLabel())).toBeDefined();
    expect(mockPost).toHaveBeenCalledTimes(1);
});

test('a double tap creates one paid job', async () => {
    let resolve!: (value: unknown) => void;
    mockPost.mockReturnValue(new Promise(r => { resolve = r; }));
    await ready();
    const generate = button(generateLabel());
    await act(async () => { generate.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); generate.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    await act(async () => resolve({ job_id: 'job-1' }));
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledTimes(1);
});

test('leaving does not abort the submission, and reopening shows the same job without a second POST', async () => {
    let resolve!: (value: unknown) => void;
    mockPost.mockReturnValue(new Promise(r => { resolve = r; }));
    await ready(); await click(button(generateLabel()));
    const signal = mockUpload.mock.calls[0][4] as AbortSignal;
    await leave();
    expect(signal.aborted).toBe(false);
    await open();
    await act(async () => resolve({ job_id: 'job-1' }));
    expect(text(t('crunTemplates.run.submitted')).length).toBeGreaterThan(0);
    await leave(); await open();
    expect(text(t('crunTemplates.run.submitted')).length).toBeGreaterThan(0);
    expect(mockPost).toHaveBeenCalledTimes(1);
});

test('a finished run is let go on leaving, so the next visit is a new form', async () => {
    mockJob.mockResolvedValue(job('succeeded'));
    await ready(); await click(button(generateLabel())); await tick(1000);
    await leave(); await open();
    expect(button(generateLabel())).toBeDefined();
});

test.each([
    ['network', new ApiError(0, 'network')],
    ['server error', new ApiError(500, 'internal')],
    ['rate limit', new ApiError(429, 'rate_limited')],
])('after a %s the same request replays its key and uploads, even after leaving', async (_name, error) => {
    mockPost.mockRejectedValueOnce(error);
    await ready(); await click(button(generateLabel()));
    expect(text(t('crunTemplates.run.failed')).length).toBeGreaterThan(0);
    await leave(); await open(); await ready();
    await click(button(generateLabel()));
    expect(posted()[1]).toEqual(posted()[0]);
    expect(mockUpload).toHaveBeenCalledTimes(1);
});

test('a clear refusal starts a new key and new uploads', async () => {
    mockPost.mockRejectedValueOnce(new ApiError(402, 'insufficient_balance'));
    await ready(); await click(button(generateLabel()));
    expect(text(t('generation.insufficientCredits')).length).toBeGreaterThan(0);
    await click(button(generateLabel()));
    expect(posted()[1].idempotency_key).not.toBe(posted()[0].idempotency_key);
    expect(mockUpload).toHaveBeenCalledTimes(2);
});

test('another account never sees this account\'s run', async () => {
    await ready(); await click(button(generateLabel()));
    await leave(); mockOwner = 'someone-else'; await open();
    expect(text(t('crunTemplates.run.submitted'))).toHaveLength(0);
    expect(button(generateLabel())).toBeDefined();
});

test('another request in between does not lose the first unanswered key, and a new price keeps it', async () => {
    mockPost.mockRejectedValueOnce(new ApiError(0, 'network'));
    await ready(); await click(button(generateLabel()));
    mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///b.jpg', fileSize: 11, mimeType: 'image/jpeg', fileName: 'b.jpg' }] });
    mockUpload.mockRejectedValueOnce(new ApiError(0, 'upload_failed'));
    await click(button(t('crunTemplates.run.images'))); await click(button(generateLabel()));
    await leave(); mockParams = { ...mockParams, credits: '50' }; await open(); await ready();
    await click(button(t('crunTemplates.run.generate', { credits: 50 })));
    expect(posted()).toHaveLength(2);
    expect(posted()[1].idempotency_key).toBe(posted()[0].idempotency_key);
    expect(posted()[1].confirmed_credits).toBe(50);
});

test('another account signing in during the uploads stops them and creates no job', async () => {
    mockParams = { ...mockParams, max: '2' };
    await leave(); await open();
    mockPick.mockResolvedValue({ canceled: false, assets: ['a', 'b'].map(name => ({ uri: `file:///${name}.jpg`, fileSize: 10, mimeType: 'image/jpeg', fileName: `${name}.jpg` })) });
    let signal!: AbortSignal;
    mockUpload.mockImplementationOnce(async (...args: unknown[]) => { signal = args[4] as AbortSignal; await act(async () => switchAccount('someone-else')); return 'uploads/a'; });
    await ready(); await click(button(generateLabel()));
    expect(signal.aborted).toBe(true);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockPost).not.toHaveBeenCalled();
    await leave(); mockOwner = 'owner'; await open();
    expect(text(t('crunTemplates.run.failed'))).toHaveLength(0);
});

describe('subject guidance and wait time', () => {
    const guideTitle = () => text(t('crunTemplates.guide.title')).length > 0;
    const petWarning = () => text(t('crunTemplates.guide.pet')).length > 0;
    const klingWait = () => text(t('crunTemplates.run.klingWait')).length > 0;
    async function reopen(extra: Record<string, string>) { await leave(); mockParams = { ...mockParams, ...extra }; await open(); }

    test('a pet-only template warns that it only makes pets and asks for the user\'s own pet, above the photo picker', async () => {
        await reopen({ subject: 'pet' });
        expect(guideTitle()).toBe(true);
        expect(petWarning()).toBe(true);
        expect(text(t('crunTemplates.guide.petTitle')).length).toBeGreaterThan(0);
        const order = root.container.queryAll(n => n.children.includes(t('crunTemplates.guide.pet')) || n.props.accessibilityLabel === t('crunTemplates.run.images'));
        expect(order[0].children).toContain(t('crunTemplates.guide.pet'));
    });

    test.each([
        ['person_and_pet', 'crunTemplates.guide.person_and_pet'],
        ['person', 'crunTemplates.guide.person'],
        ['couple', 'crunTemplates.guide.couple'],
        ['person_or_pet', 'crunTemplates.guide.person_or_pet'],
        ['product', 'crunTemplates.guide.product'],
        ['general', 'crunTemplates.guide.general'],
    ])('%s templates get their own upload instructions and no pet warning', async (subject, key) => {
        await reopen({ subject });
        expect(guideTitle()).toBe(true);
        expect(text(t(key)).length).toBeGreaterThan(0);
        expect(petWarning()).toBe(false);
    });

    test('an unknown or missing subject falls back to the general instructions', async () => {
        await reopen({ subject: 'dragon' });
        expect(text(t('crunTemplates.guide.general')).length).toBeGreaterThan(0);
        expect(petWarning()).toBe(false);
    });

    test('a template without images shows no upload guide', async () => {
        await reopen({ subject: 'pet', min: '0', max: '0' });
        expect(guideTitle()).toBe(false);
    });

    test('Kling runs say 4 to 8 minutes before and while the job runs, and drop it once finished', async () => {
        expect(klingWait()).toBe(true);
        await ready(); await click(button(generateLabel()));
        expect(text(t('crunTemplates.run.submitted')).length).toBeGreaterThan(0);
        expect(klingWait()).toBe(true);
        mockJob.mockResolvedValue(job('succeeded'));
        await tick(30_000);
        expect(klingWait()).toBe(false);
    });

    test.each(['seedance', 'vidu'])('%s runs make no Kling wait-time promise', async (provider) => {
        await reopen({ provider });
        expect(klingWait()).toBe(false);
    });
});

describe('guidance matches how many photos the template takes (QA-P1-01)', () => {
    const shows = (key: Parameters<typeof t>[0]) => text(t(key)).length > 0;
    async function reopen(extra: Record<string, string>) { await leave(); mockParams = { ...mockParams, ...extra }; await open(); }
    const together = /one photo (?:that shows both|of both people together)|together with their pet/i;
    const separately = /separate/i;
    const guideText = () => root.container.queryAll(n => n.children.some((child: unknown) => typeof child === 'string' && /^(?:This template|Upload|One clear|Use clear)/.test(child))).map(n => n.children.join(''));

    test('Kling toss_run and two_hug (couple, 2-2) ask for separate photos and never one photo of both', async () => {
        for (const catalogId of ['kling:toss_run', 'kling:two_hug']) {
            await reopen({ provider: 'kling', catalogId, subject: 'couple', min: '2', max: '2' });
            expect(shows('crunTemplates.guideSeparate.couple')).toBe(true);
            expect(shows('crunTemplates.guide.couple')).toBe(false);
            expect(shows('crunTemplates.guideEither.couple')).toBe(false);
        }
        expect(t('crunTemplates.guideSeparate.couple')).not.toMatch(/or one photo/i);
    });

    test('a Seedance couple template with one photo asks for one photo of both and never separate photos', async () => {
        await reopen({ provider: 'seedance', catalogId: 'seedance:double', subject: 'couple', min: '1', max: '1' });
        expect(shows('crunTemplates.guide.couple')).toBe(true);
        expect(guideText().join(' ')).toMatch(together);
        expect(guideText().join(' ')).not.toMatch(separately);
    });

    test('a couple template taking 1-2 photos offers both ways', async () => {
        await reopen({ subject: 'couple', min: '1', max: '2' });
        expect(shows('crunTemplates.guideEither.couple')).toBe(true);
        expect(t('crunTemplates.guideEither.couple')).toMatch(together);
        expect(t('crunTemplates.guideEither.couple')).toMatch(separately);
    });

    test('person and pet: 2-2 separate, 1-1 together, 1-2 either', async () => {
        await reopen({ subject: 'person_and_pet', min: '2', max: '2' });
        expect(shows('crunTemplates.guideSeparate.person_and_pet')).toBe(true);
        await reopen({ subject: 'person_and_pet', min: '1', max: '1' });
        expect(shows('crunTemplates.guide.person_and_pet')).toBe(true);
        expect(t('crunTemplates.guide.person_and_pet')).not.toMatch(separately);
        await reopen({ subject: 'person_and_pet', min: '1', max: '2' });
        expect(shows('crunTemplates.guideEither.person_and_pet')).toBe(true);
    });

    test('person 1-1 keeps the one-person wording', async () => {
        await reopen({ subject: 'person', min: '1', max: '1' });
        expect(shows('crunTemplates.guide.person')).toBe(true);
    });

    test('person 1-2 says one photo is enough and more are optional', async () => {
        await reopen({ subject: 'person', min: '1', max: '2' });
        expect(shows('crunTemplates.guideOptional.person')).toBe(true);
        expect(shows('crunTemplates.guide.person')).toBe(false);
        expect(t('crunTemplates.guideOptional.person')).toMatch(/one photo is enough/i);
    });

    test.each([['2', '2'], ['2', '5'], ['3', '3']])('person %s-%s (e.g. daily_ootd) says more than one photo and never "just one person"', async (min, max) => {
        await reopen({ catalogId: 'kling:daily_ootd', subject: 'person', min, max });
        expect(shows('crunTemplates.guideMulti.person')).toBe(true);
        expect(guideText().join(' ')).not.toMatch(/just one person/i);
    });

    test('a pet template taking several photos keeps the pet-only warning and adds the multi-photo line', async () => {
        await reopen({ subject: 'pet', min: '2', max: '2' });
        expect(shows('crunTemplates.guide.pet')).toBe(true);
        expect(shows('crunTemplates.guideMulti.pet')).toBe(true);
    });
});

test('shows the chosen reference inline before any submission', async () => {
    await click(button(t('crunTemplates.run.images')));
    expect(root.container.queryAll(n => n.props.testID === 'template-reference').length).toBeGreaterThan(0);
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
});
