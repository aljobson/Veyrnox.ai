import * as introFocus from '../src/components/introFocus';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import FirstRun from '../src/app/(app)/first-run';
import { estimateCredits, fetchCatalogCached, type CatalogModel } from '../src/lib/media';
import { t } from '../src/lib/i18n';
import { writeFirstGoal } from '../src/lib/firstGoalStore';
import { loadFirstOnboarding, replayFirstOnboarding, writeFirstOnboarding, writeFirstOnboardingOver, writeFirstProfile } from '../src/lib/firstProfileStore';
import { noteOnboardingCompleted } from '../src/lib/celebrate';
import { createDraftToKeep } from '../src/lib/createDraftStore';
import { markWelcomeSeen } from '../src/lib/markWelcomeSeen';
import { fetchPresets } from '../src/lib/presets';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { DEFAULT_APPEARANCE, tokensForScheme } from '../src/theme';

// The first test pays for loading the screen and its modules cold, which can pass 5 s on a busy machine.
jest.mock('expo-secure-store', () => ({
    getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined,
}));
jest.setTimeout(20000);

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockPrompt: CatalogModel = { id: 'prompt-image', name: 'Prompt image', modality: 'text-to-image', credits: 2, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: jest.fn() }));
jest.mock('../src/lib/firstGoalStore', () => ({ writeFirstGoal: jest.fn(async () => undefined) }));
jest.mock('../src/lib/firstProfileStore', () => ({ loadFirstOnboarding: jest.fn(), replayFirstOnboarding: jest.fn(async () => null), writeFirstOnboardingOver: jest.fn(async () => true), writeFirstOnboarding: jest.fn(async () => true), writeFirstProfile: jest.fn(async () => ({})) }));
jest.mock('../src/lib/celebrate', () => ({ ...jest.requireActual('../src/lib/celebrate'), noteOnboardingCompleted: jest.fn() }));
jest.mock('../src/lib/createDraftStore', () => ({ createDraftToKeep: jest.fn(async () => null) }));
jest.mock('../src/lib/markWelcomeSeen', () => ({ markWelcomeSeen: jest.fn(async () => undefined) }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
jest.mock('../src/lib/presets', () => ({ fetchPresets: jest.fn(async () => []) }));
jest.mock('../src/auth/AuthProvider', () => { const api = { getBalance: async () => ({ free_credits: 10 }) }; const task = { user: 'A', gen: 1, current: () => true }; return { useAuth: () => ({ api, beginSessionTask: () => task }) }; });

let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const windowDimensions = jest.spyOn(require('react-native'), 'useWindowDimensions');
// Answers are radios now; Skip, Back and Start creating stay buttons.
const buttons = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' || n.props.accessibilityRole === 'radio');
const labelled = (label: string) => buttons().find(n => n.props.accessibilityLabel === label);
const hasText = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;
// A chosen answer holds for a beat (so its tick shows) before the next question; the timers are advanced past it.
const press = async (label: string) => { await act(async () => { labelled(label)!.props.onClick(event); jest.advanceTimersByTime(400); }); };
const skip = () => press(t('create.firstGoal.skip'));

beforeEach(async () => {
    jest.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    windowDimensions.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    root = createRoot();
    for (const fn of [mockPush, mockReplace, writeFirstGoal, writeFirstProfile, writeFirstOnboarding, writeFirstOnboardingOver, replayFirstOnboarding, markWelcomeSeen] as jest.Mock[]) fn.mockClear();
    jest.mocked(loadFirstOnboarding).mockReset().mockResolvedValue({ goal: null, role: null, destination: null, version: 1, currentStep: 'goal', completed: false });
    jest.mocked(fetchCatalogCached).mockReset().mockResolvedValue({ value: [mockPrompt], meta: { fromCache: false, stale: false, savedAt: Date.now(), ageMs: 0 } } as never);
    jest.mocked(fetchPresets).mockReset().mockResolvedValue([]);
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });
const start = () => press(t('welcome.go'));

test('asks the goal first (under Vey\'s hello), then where it will go, then the role, one per screen; each answer is saved on the phone and sent to the account', async () => {
    await act(async () => root.render(<FirstRun />));
    expect(hasText(t('create.firstGoal.title'))).toBe(true);
    expect(hasText(t('welcome.hello.title'))).toBe(true);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radiogroup' && n.props.accessibilityLabel === t('create.firstGoal.title'))).toHaveLength(1);
    const goalCards = root.container.queryAll(n => n.props.testID === 'onboarding-choice-tile');
    expect(goalCards).toHaveLength(6);
    expect(goalCards.every(card => card.props.accessibilityRole === 'radio' && card.props.accessibilityState.checked === false)).toBe(true);
    const vividSurfaces = new Set(goalCards.map(card => RN.StyleSheet.flatten(card.props.style).backgroundColor));
    expect(vividSurfaces.size).toBeGreaterThanOrEqual(5);
    for (const card of goalCards) {
        const icon = card.queryAll(n => n.props.testID === 'onboarding-choice-icon')[0];
        const label = card.queryAll(n => n.props.testID === 'onboarding-choice-label')[0];
        expect(RN.StyleSheet.flatten(icon.props.style)).toMatchObject({ alignSelf: 'flex-end', width: 64, height: 64 });
        expect(icon.queryAll(n => {
            const style = RN.StyleSheet.flatten(n.props.style);
            return style?.width === 40 && style?.height === 40;
        })).toHaveLength(1);
        expect(RN.StyleSheet.flatten(label.props.style)).toMatchObject({ alignSelf: 'flex-start', marginTop: 'auto' });
    }
    await press(t('create.firstGoal.video'));
    expect(writeFirstGoal).toHaveBeenCalledWith('video');
    expect(replayFirstOnboarding).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ goal: 'video', completed: false, pending: true }));
    expect(hasText(t('create.firstRun.destTitle'))).toBe(true);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-choice-tile')).toHaveLength(4);
    await press(t('create.firstRun.dest.reels'));
    expect(writeFirstProfile).toHaveBeenLastCalledWith({ destination: 'reels' });
    expect(hasText(t('create.firstRun.roleTitle'))).toBe(true);
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-choice-tile')).toHaveLength(5);
    expect(mockReplace).not.toHaveBeenCalled();
    await press(t('create.firstRun.role.creator'));
    expect(writeFirstProfile).toHaveBeenLastCalledWith({ role: 'creator' });
    // A creation goal ends on the recap, which names the idea; Start creating carries on.
    expect(mockReplace).not.toHaveBeenCalled();
    expect(hasText(t('create.firstRun.suggested'))).toBe(true);
    await start();
    expect(mockReplace).toHaveBeenCalledWith('/');
});

test('account-backed resume loading is visible and named instead of presenting a blank screen', async () => {
    jest.mocked(loadFirstOnboarding).mockReturnValue(new Promise(() => {}));
    await act(async () => root.render(<FirstRun />));
    const progress = root.container.queryAll(n => n.props.accessibilityRole === 'progressbar' && n.props.accessibilityLabel === t('common.loading'));
    expect(progress).toHaveLength(1);
    expect(hasText(t('common.loading'))).toBe(true);
});

test('landscape AX journey keeps neutral choices inside both physical side insets', async () => {
    windowDimensions.mockReturnValue({ width: 844, height: 390, scale: 3, fontScale: 1.3 });
    await act(async () => {
        root.render(<SafeAreaInsetsContext.Provider value={{ top: 0, right: 59, bottom: 21, left: 59 }}><FirstRun /></SafeAreaInsetsContext.Provider>);
        await Promise.resolve(); await Promise.resolve();
    });
    const safeFrame = root.container.queryAll(node => {
        const style = RN.StyleSheet.flatten(node.props.style);
        return style?.paddingLeft === 59 && style?.paddingRight === 59 && style?.paddingBottom === 21;
    });
    expect(safeFrame).toHaveLength(1);
    const choices = root.container.queryAll(node => node.props.testID === 'onboarding-choice-row');
    expect(choices).toHaveLength(6);
    expect(choices.every(choice => RN.StyleSheet.flatten(choice.props.style).minHeight === 64)).toBe(true);
});

test('a goal card keeps its icon when a real template preview is available', async () => {
    jest.mocked(fetchPresets).mockResolvedValue([
        { id: 'image-preview', available: true, modality: 'text-to-image', posterUrl: 'https://example.invalid/onboarding.jpg' },
    ] as never);
    const settings = { ...DEFAULT_APPEARANCE, theme: 'light' as const };
    const palette = tokensForScheme('light', settings);
    await act(async () => root.render(<AppearanceContext.Provider value={settings}><FirstRun /></AppearanceContext.Provider>));
    const image = labelled(t('create.firstGoal.image'))!;
    expect(image.queryAll(n => n.props.testID === 'onboarding-choice-icon')).toHaveLength(1);
    expect(image.queryAll(n => n.props.testID === 'onboarding-choice-label')).toHaveLength(1);
    const preview = image.queryAll(n => n.props.testID === 'onboarding-choice-photo')[0];
    expect(RN.StyleSheet.flatten(preview.props.style).opacity).toBe(0.38);
    const shade = image.queryAll(n => n.props.testID === 'onboarding-choice-shade')[0];
    expect(RN.StyleSheet.flatten(shade.props.style)).toMatchObject({ ...RN.StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.24)' });
    const layers = image.queryAll(n => ['onboarding-choice-photo', 'onboarding-choice-shade', 'onboarding-choice-label'].includes(n.props.testID));
    expect(layers.map(n => n.props.testID)).toEqual(['onboarding-choice-photo', 'onboarding-choice-shade', 'onboarding-choice-label']);
    const label = image.queryAll(n => n.props.testID === 'onboarding-choice-label')[0];
    expect(RN.StyleSheet.flatten(label.props.style).color).toBe(palette.onMedia);
    const badge = image.queryAll(n => n.props.testID === 'onboarding-choice-icon')[0];
    expect(RN.StyleSheet.flatten(badge.props.style).backgroundColor).toBe('rgba(255,255,255,0.16)');
});

test('a creation goal opens that kind\'s starter form with the work example for a creator', async () => {
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.image'));
    await press(t('create.firstRun.dest.youtube'));
    await press(t('create.firstRun.role.business'));
    await start();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId: 'prompt-image', prompt: t('create.firstRun.example.work.image') } });
});

test('a hobbyist gets the everyday example, and Edit goes to its tab', async () => {
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.audio'));
    await press(t('create.firstRun.dest.private'));
    await press(t('create.firstRun.role.hobbyist'));
    await start();
    expect(mockPush).not.toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ prompt: t('create.firstRun.example.work.audio') }) }));
    await act(async () => root.unmount());
    root = createRoot(); mockPush.mockClear();
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.edit'));
    await press(t('create.firstRun.dest.tiktok'));
    await press(t('create.firstRun.role.pro'));
    // Edit is an answered goal, so it ends on the recap (a sample before the paywall) and only Continue leaves it.
    expect(mockPush).not.toHaveBeenCalled();
    expect(hasText(t('create.firstRun.suggested'))).toBe(true);
    await start();
    expect(mockPush).toHaveBeenCalledWith('/editor');
});

test('every screen can be skipped; skipping all three records "skipped" and lands on the next screen', async () => {
    await act(async () => root.render(<FirstRun />));
    await skip(); await skip(); await skip();
    expect(writeFirstGoal).toHaveBeenCalledWith('skipped');
    expect(writeFirstProfile).toHaveBeenCalledWith({ destination: 'skipped' });
    expect(writeFirstProfile).toHaveBeenCalledWith({ role: 'skipped' });
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(mockPush).not.toHaveBeenCalled();
});

test('an account that already answered is not asked again and goes straight on', async () => {
    jest.mocked(loadFirstOnboarding).mockResolvedValue({ goal: 'video', role: 'creator', destination: null, version: 1, currentStep: null, completed: true });
    await act(async () => root.render(<FirstRun />));
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(hasText(t('create.firstRun.roleTitle'))).toBe(false);
});

test('a partial account resumes at the authoritative step and completes through recap', async () => {
    jest.mocked(loadFirstOnboarding).mockResolvedValue({ goal: 'video', role: null, destination: 'youtube', version: 1, currentStep: 'role', completed: false });
    await act(async () => root.render(<FirstRun />));
    expect(hasText(t('create.firstRun.roleTitle'))).toBe(true);
    expect(hasText(t('create.firstGoal.title'))).toBe(false);
    await press(t('create.firstRun.role.creator'));
    expect(hasText(t('create.firstRun.suggested'))).toBe(true);
    await start();
    expect(replayFirstOnboarding).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ currentStep: 'recap', completed: false, pending: true, completeRequested: true }));
});

test('the welcome is marked seen only when the questions end, so quitting part-way brings them back next launch', async () => {
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.video'));
    await press(t('create.firstRun.dest.reels'));
    expect(markWelcomeSeen).not.toHaveBeenCalled();
    await press(t('create.firstRun.role.creator'));
    expect(markWelcomeSeen).not.toHaveBeenCalled();
    await start();
    expect(markWelcomeSeen).toHaveBeenCalledTimes(1);
});

test('an account that already answered is marked seen at once, so it is never looped back to the welcome', async () => {
    jest.mocked(loadFirstOnboarding).mockResolvedValue({ goal: null, role: 'skipped', destination: null, version: 0, currentStep: null, completed: true });
    await act(async () => root.render(<FirstRun />));
    expect(markWelcomeSeen).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/');
});

test('Back after a pick cancels the pending hop, and a real answer is not replaced by a skip', async () => {
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.video'));
    // Pick a destination and go Back at once: the hop to the next question must not still fire.
    await act(async () => { labelled(t('create.firstRun.dest.reels'))!.props.onClick(event); });
    await act(async () => { labelled(t('public.vey.back'))!.props.onClick(event); jest.advanceTimersByTime(400); });
    expect(hasText(t('create.firstGoal.title'))).toBe(true);
    // Skipping the goal again keeps "video": nothing is written over it.
    jest.mocked(writeFirstGoal).mockClear();
    await skip();
    expect(writeFirstGoal).not.toHaveBeenCalledWith('skipped');
});

test('completion leaves immediately while failed background replay remains truthfully pending', async () => {
    jest.mocked(replayFirstOnboarding).mockImplementation(() => new Promise(() => {}));
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.image'));
    await press(t('create.firstRun.dest.youtube'));
    await press(t('create.firstRun.role.business'));
    await start();
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(writeFirstOnboarding).toHaveBeenLastCalledWith('A', expect.objectContaining({ completed: false, pending: true, completeRequested: true }), expect.anything());
    expect(writeFirstOnboarding).not.toHaveBeenCalledWith('A', expect.objectContaining({ completed: true }), expect.anything());
});

test('tapping Start creating twice opens the starter form once', async () => {
    await act(async () => root.render(<FirstRun />));
    await press(t('create.firstGoal.image'));
    await press(t('create.firstRun.dest.youtube'));
    await press(t('create.firstRun.role.business'));
    await act(async () => { labelled(t('welcome.go'))!.props.onClick(event); labelled(t('welcome.go'))!.props.onClick(event); });
    expect(mockPush).toHaveBeenCalledTimes(1);
});

describe('one question (ADR-0380 phase 4)', () => {
    const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    beforeEach(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true'; });
    afterAll(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });
    const mount = async () => { await act(async () => { root.render(<FirstRun />); await Promise.resolve(); await Promise.resolve(); }); };
    const envelope = (goal: string, role: string | null = null, destination: string | null = null) =>
        ({ goal, role, destination, version: 0, currentStep: null, completed: true, pending: true });

    test('asks what to make with all six choices visible by default and no expand/collapse toggle, then Skip', async () => {
        await mount();
        expect(hasText(t('create.firstRun.makeTitle'))).toBe(true);
        expect(root.container.queryAll(n => n.props.testID === 'goal-preview-stage')).toHaveLength(1);
        expect(labelled(t('paywallOffer.more'))).toBeFalsy();
        expect(labelled(t('paywallOffer.less'))).toBeFalsy();
        expect(buttons().slice(-7).map(n => n.props.accessibilityLabel))
            .toEqual([t('create.firstGoal.image'), t('create.firstGoal.video'), t('create.firstGoal.audio'), t('create.firstGoal.editVideo'), t('create.firstGoal.editMusic'), t('create.firstGoal.publish'), t('create.firstGoal.skip')]);
        // One app takes them from making to editing to publishing.
        expect(hasText(t('create.firstRun.journey.title'))).toBe(true);
        for (const step of ['make', 'edit', 'share'] as const) expect(hasText(t(`create.firstRun.journey.${step}`))).toBe(true);
        // They commit and move on at once, so they are buttons and nothing is announced as a set of radios.
        expect(root.container.queryAll(n => ['radio', 'radiogroup'].includes(n.props.accessibilityRole))).toHaveLength(0);
        expect(buttons().every(n => n.props.accessibilityState?.checked === undefined)).toBe(true);
        expect(labelled(t('create.firstGoal.skip'))).toBeTruthy();
        expect(hasText(t('create.firstRun.destTitle'))).toBe(false);
        expect(hasText(t('create.firstRun.roleTitle'))).toBe(false);
    });

    const next = () => press(t('vibe.language.continue'));
    const shared = async (work = false, finish = true) => {
        await press(t(work ? 'onboarding.intro.business' : 'onboarding.intro.hobbyist'));
        await next();
        await press(work ? 'Instagram Reels · 9:16' : t('create.firstRun.dest.private'));
        expect(writeFirstOnboardingOver).not.toHaveBeenCalled();
        if (finish) await next();
    };
    const complete = (goal: string, role = 'hobbyist', destination = 'private') =>
        ({ goal, role, destination, version: 1, currentStep: 'recap', completed: false, pending: true, completeRequested: true });
    test('image opens with the everyday example and queues both shared answers', async () => {
        await mount();
        await press(t('create.firstGoal.image'));
        await shared();
        expect(writeFirstGoal).toHaveBeenCalledWith('image');
        expect(writeFirstProfile).toHaveBeenCalledWith({ role: 'hobbyist', destination: 'private' });
        expect(writeFirstOnboardingOver).toHaveBeenCalledWith('A', complete('image'), expect.anything(), expect.anything());
        expect(replayFirstOnboarding).toHaveBeenCalledWith(expect.anything(), expect.anything(), complete('image'));
        expect(mockReplace).toHaveBeenCalledWith('/');
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId: 'prompt-image', prompt: t('create.firstGoal.example.image') } });
    });

    test('a role and destination are used in the example and frame', async () => {
        await mount();
        await press(t('create.firstGoal.image'));
        await shared(true);
        expect(writeFirstOnboardingOver).toHaveBeenCalledWith('A', complete('image', 'business', 'reels'), expect.anything(), expect.anything());
        expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ params: { modelId: 'prompt-image', prompt: t('create.firstRun.example.work.image'), aspect: '9:16' } }));
    });

    test('audio opens Music at Song, not the Audio hub', async () => {
        await mount();
        await press(t('create.firstGoal.audio'));
        await shared();
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/music/create');
    });

    test('edit a video opens the Editor tab', async () => {
        await mount();
        await press(t('create.firstGoal.editVideo'));
        await shared();
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/editor');
    });

    test('edit music opens the Beat editor', async () => {
        await mount();
        await press(t('create.firstGoal.editMusic'));
        await shared();
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/beats');
    });

    test('Skip stores "skipped" and stays Home', async () => {
        await mount();
        await skip();
        expect(writeFirstGoal).toHaveBeenCalledWith('skipped');
        expect(writeFirstOnboardingOver).toHaveBeenCalledWith('A', envelope('skipped'), expect.anything(), expect.anything());
        expect(mockReplace).toHaveBeenCalledWith('/');
        expect(mockPush).not.toHaveBeenCalled();
    });

    test('an older incomplete account that already has a goal is not asked again', async () => {
        jest.mocked(loadFirstOnboarding).mockResolvedValue({ goal: 'video', role: null, destination: null, version: 1, currentStep: 'destination', completed: false });
        await mount();
        expect(mockReplace).toHaveBeenCalledWith('/');
        expect(writeFirstGoal).not.toHaveBeenCalled();
        expect(hasText(t('create.firstRun.makeTitle'))).toBe(false);
    });

    test.each([
        [{ modelId: 'prompt-image' }, { pathname: '/create/[modelId]', params: { modelId: 'prompt-image' } }],
        [{ modelId: 'withdrawn' }, { pathname: '/create/[modelId]', params: { modelId: 'prompt-image', prompt: t('create.firstGoal.example.image') } }],
        [{ modelId: null }, { pathname: '/create/[modelId]', params: { modelId: 'prompt-image', prompt: t('create.firstGoal.example.image') } }],
    ] as const)('a saved draft is opened without the example (%o)', async (kept, href) => {
        jest.mocked(createDraftToKeep).mockResolvedValueOnce(kept);
        await mount();
        await press(t('create.firstGoal.image'));
        await shared();
        expect(createDraftToKeep).toHaveBeenCalledWith('A', expect.anything());
        expect(mockPush.mock.calls).toEqual([[href]]);
    });

    test('the saved draft is read before leaving, so nothing opens late', async () => {
        let release!: (value: null) => void;
        jest.mocked(createDraftToKeep).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
        await mount();
        await press(t('create.firstGoal.image'));
        await shared();
        expect(mockReplace).not.toHaveBeenCalled();
        await act(async () => { release(null); await Promise.resolve(); });
        expect(mockReplace).toHaveBeenCalledWith('/');
        expect(mockPush).toHaveBeenCalledTimes(1);
    });

    test('an account that cannot be read is tried again and then left, never asked', async () => {
        jest.mocked(loadFirstOnboarding).mockReset().mockResolvedValue(null);
        jest.mocked(noteOnboardingCompleted).mockClear();
        await mount();
        expect(mockReplace).not.toHaveBeenCalled();
        await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); await Promise.resolve(); });
        expect(loadFirstOnboarding).toHaveBeenCalledTimes(2);
        expect(mockReplace).toHaveBeenCalledWith('/');
        expect(hasText(t('create.firstRun.makeTitle'))).toBe(false);
        expect(writeFirstGoal).not.toHaveBeenCalled();
        expect(writeFirstOnboardingOver).not.toHaveBeenCalled();
        expect(noteOnboardingCompleted).not.toHaveBeenCalled();
    });

    test('a read that works the second time asks, and a throwing read is the same as a failed one', async () => {
        jest.mocked(loadFirstOnboarding).mockReset().mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ goal: null, role: null, destination: null, version: 1, currentStep: 'goal', completed: false });
        await mount();
        await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); await Promise.resolve(); });
        expect(hasText(t('create.firstRun.makeTitle'))).toBe(true);
        expect(mockReplace).not.toHaveBeenCalled();
    });

    test('double tap on final Continue writes and routes only once', async () => {
        await mount();
        await press(t('create.firstGoal.audio'));
        await shared(false, false);
        const button = labelled(t('vibe.language.continue'))!;
        await act(async () => { button.props.onClick(event); button.props.onClick(event); });
        expect(writeFirstGoal).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
    });

    test.each(['prompt-image', 'saved-video', null])('Video stays Video with saved model %s and keeps preset out of sync', async modelId => {
        jest.mocked(createDraftToKeep).mockResolvedValueOnce(modelId ? { modelId } : null);
        const video = { ...mockPrompt, modality: 'text-to-video', id: 'veo-3.1-lite-kie', credits: 23 };
        jest.mocked(fetchCatalogCached).mockResolvedValueOnce({ value: [mockPrompt, video, { ...video, id: 'saved-video' }] } as never);
        await mount();
        await press(t('create.firstGoal.video'));
        await shared();
        await press(t('onboarding.intro.how'));
        expect(mockPush).not.toHaveBeenCalled();
        await next();
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId: modelId === 'saved-video' ? modelId : video.id } });
        expect(replayFirstOnboarding).toHaveBeenCalledWith(expect.anything(), expect.anything(), complete('video'));
    });

    test('measured speed wins over a lower video quote when Lite is absent', async () => {
        const fast = { ...mockPrompt, modality: 'text-to-video', id: 'hailuo-02-kie', credits: 39, durations: [5] };
        const slow = { ...fast, id: 'wan-2.5-kie', credits: 5 };
        jest.mocked(fetchCatalogCached).mockResolvedValueOnce({ value: [slow, fast] } as never);
        await mount();
        await press(t('create.firstGoal.video'));
        await shared();
        await press(t('onboarding.intro.story'));
        await next();
        const chosen = [slow, fast].find(m => m.id === mockPush.mock.calls[0][0].params.modelId)!;
        expect(chosen.id).toBe(fast.id);
        expect(estimateCredits(chosen, 5)).toBe(39);
    });

    test('fresh headings receive focus once and Back returns focus to the checked role', async () => {
        const focus = jest.spyOn(introFocus, 'scheduleIntroFocus');
        try {
            await mount();
            await press(t('create.firstGoal.video'));
            expect(focus).toHaveBeenCalledTimes(1);
            const heading = focus.mock.calls[0][0];
            await press(t('onboarding.intro.creator'));
            expect(focus).toHaveBeenCalledTimes(1);
            await next();
            expect(focus).toHaveBeenCalledTimes(2);
            expect(focus.mock.calls[1][0]).toBe(heading);
            await press(t('onboarding.back'));
            expect(focus).toHaveBeenCalledTimes(3);
            expect(focus.mock.calls[2][0]).not.toBe(heading);
            expect(labelled(t('onboarding.intro.creator'))?.props.accessibilityState.checked).toBe(true);
        } finally { focus.mockRestore(); }
    });

    test.each(['editVideo', 'editMusic'] as const)('returned Edit choice stays selected (%s)', async choice => {
        await mount();
        await press(t(`create.firstGoal.${choice}`));
        await press(t('onboarding.back'));
        for (const id of ['editVideo', 'editMusic'] as const) {
            expect(labelled(t(`create.firstGoal.${id}`))?.props.accessibilityState).toMatchObject({ disabled: false, selected: id === choice });
        }
    });

    test('missing video stays on step three and a failed write retries without a second route', async () => {
        await mount();
        await press(t('create.firstGoal.video'));
        await shared();
        await press(t('onboarding.intro.story'));
        await next();
        expect(mockReplace).not.toHaveBeenCalled();
        expect(writeFirstGoal).not.toHaveBeenCalled();
        jest.mocked(fetchCatalogCached).mockResolvedValue({ value: [{ ...mockPrompt, modality: 'text-to-video', id: 'v' }] } as never);
        jest.mocked(writeFirstOnboardingOver).mockResolvedValueOnce(false);
        await press(t('recovery.retry'));
        expect(hasText(t('onboarding.intro.error'))).toBe(true);
        expect(mockPush).not.toHaveBeenCalled();
        await press(t('recovery.retry'));
        expect(mockPush).toHaveBeenCalledTimes(1);
    });
});
