import { act } from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRoot, type Root } from 'test-renderer';
import { FirstRunGate } from '../src/components/FirstRunGate';
import { afterAnalyticsChoice, isFirstRunPending, setFirstRunUser } from '../src/lib/firstRunPending';
import { loadFirstOnboarding } from '../src/lib/firstProfileStore';
import { applyPendingPreAuthOnboarding } from '../src/lib/preAuthOnboarding';
import { forgetSignupDraft, resetSignupArrival, signupArrival, writeSignupDraft } from '../src/lib/signupDraft';
import { resetWelcomeRedirect, FIRST_RUN_SLOT } from '../src/lib/firstRun';
import { appStorage } from '../src/lib/appCache';
import { readConsent } from '../src/lib/analytics/consent';

const mockPush = jest.fn(), mockReplace = jest.fn();
const mockRouter = { push: mockPush, replace: mockReplace };
let mockPathname = '/';
const mockSecure = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (key: string) => mockSecure.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { mockSecure.set(key, value); }),
}));
jest.mock('expo-router', () => ({ usePathname: () => mockPathname, useRootNavigationState: () => ({ key: 'root' }), useRouter: () => mockRouter }));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: jest.fn(async () => ({ favourites: [], draft: null, draft_updated_at: null })) }; const task = { user: 'account-a', gen: 1, current: () => true }; return { useAuth: () => ({ api, beginSessionTask: () => task }) }; });
jest.mock('../src/lib/firstProfileStore', () => ({ loadFirstOnboarding: jest.fn() }));
jest.mock('../src/lib/preAuthOnboarding', () => ({ applyPendingPreAuthOnboarding: jest.fn(async () => false) }));
jest.mock('../src/lib/analytics/consent', () => ({ isAnalyticsEnabled: () => true, readConsent: jest.fn(async () => 'denied') }));

let root: Root;
const mount = async () => { await act(async () => root.render(<FirstRunGate />)); };
const arrive = () => writeSignupDraft({ kind: 'image', modelId: 'cheap-image', prompt: 'My own words' });
const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(); mockPathname = '/'; mockSecure.clear(); jest.clearAllMocks();
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    await forgetSignupDraft(); resetSignupArrival(); resetWelcomeRedirect();
    await appStorage.remove(FIRST_RUN_SLOT);
    setFirstRunUser(null); setFirstRunUser('account-a');
    jest.mocked(readConsent).mockResolvedValue('denied');
    jest.mocked(applyPendingPreAuthOnboarding).mockResolvedValue(false);
    jest.mocked(loadFirstOnboarding).mockResolvedValue({ completed: false } as never);
});
afterEach(async () => { await act(async () => root.unmount()); setFirstRunUser(null); });
afterAll(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });

test('opens Create with only the model id and skips account questions for this launch', async () => {
    await arrive(); await mount();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId: 'cheap-image' } });
    expect(loadFirstOnboarding).not.toHaveBeenCalled(); expect(mockReplace).not.toHaveBeenCalled();
    mockPathname = '/create/cheap-image'; await mount();
    expect(mockPush).toHaveBeenCalledTimes(1); expect(loadFirstOnboarding).not.toHaveBeenCalled();
});

test('consent then privacy then back never opens Create before an analytics choice', async () => {
    jest.mocked(readConsent).mockResolvedValue(null);
    await arrive(); await mount();
    expect(mockReplace).toHaveBeenCalledWith('/analytics-consent');
    for (const path of ['/analytics-consent', '/legal/privacy', '/analytics-consent', '/']) {
        mockPathname = path; await mount();
        expect(mockPush).not.toHaveBeenCalled(); expect(isFirstRunPending()).toBe(true);
        expect(signupArrival('account-a')).toEqual({ modelId: 'cheap-image' });
    }
    expect(afterAnalyticsChoice()).toBe('/');
    // The consent screen unmounts when it replaces itself with home.
    await act(async () => root.unmount()); root = createRoot(); await mount();
    expect(mockPush).toHaveBeenCalledTimes(1);
});

test('pending pre-auth answers fall through to Create even while the pathname stays home', async () => {
    await arrive(); jest.mocked(applyPendingPreAuthOnboarding).mockResolvedValueOnce(true);
    await mount();
    expect(mockPathname).toBe('/'); expect(mockReplace).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId: 'cheap-image' } });
});

test('without arrival the welcome and pre-auth completion keep their existing destinations', async () => {
    await mount(); expect(mockReplace).toHaveBeenCalledWith('/welcome');
});

test('the handover sits inside the second-factor and 18+ gates', () => {
    const layout = readFileSync(join(__dirname, '../src/app/(app)/_layout.tsx'), 'utf8');
    const age = layout.indexOf('<AgeConfirmationGate>');
    expect(layout.indexOf('<MfaGate')).toBeLessThan(age);
    expect(layout.indexOf('<FirstRunGate />')).toBeGreaterThan(age);
    expect(layout.indexOf('<FirstRunGate />')).toBeLessThan(layout.indexOf('</AgeConfirmationGate>'));
});

test('sign-up and preview entry points remain wired behind the switch', () => {
    const read = (p: string) => readFileSync(join(__dirname, '../src/app', p), 'utf8');
    expect(read('sign-in.tsx')).toContain("params: { mode: 'signUp' }");
    expect(read('email.tsx')).toContain("=== 'signUp' ? 'signUp' : 'signIn'");
    expect(read('preview.tsx')).toMatch(/firstRunEnabled\(\)[\s\S]{0,200}'\/try-create'/);
});

test('a route change during a slow consent read still transfers to consent', async () => {
    let resolve!: (choice: null) => void;
    jest.mocked(readConsent).mockReturnValueOnce(new Promise(r => { resolve = r; }));
    await arrive(); await mount();
    mockPathname = '/legal/privacy'; await mount();
    await act(async () => { resolve(null); });
    expect(mockReplace).toHaveBeenCalledWith('/analytics-consent');
    expect(mockPush).not.toHaveBeenCalled(); expect(isFirstRunPending()).toBe(true);
});

test('a hung claim reaches analytics consent after its deadline without a late arrival', async () => {
    const { readSignupDraft } = jest.requireActual('../src/lib/signupDraft');
    const { createMemoryStorage } = jest.requireActual('../src/lib/cache');
    const { persistWelcomeSeen } = jest.requireActual('../src/lib/markWelcomeSeen');
    await persistWelcomeSeen();
    await arrive();
    jest.mocked(readConsent).mockResolvedValue(null);
    let release!: (value: null) => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const blocked = readSignupDraft({ ...createMemoryStorage(), get: () => {
        entered(); return new Promise<null>(resolve => { release = resolve; });
    } });
    await started;
    jest.useFakeTimers();
    try {
        await mount();
        expect(mockReplace).not.toHaveBeenCalled();
        await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
        expect(mockReplace).toHaveBeenCalledWith('/analytics-consent');
        expect(mockPush).not.toHaveBeenCalled();
        expect(isFirstRunPending()).toBe(true);
    } finally {
        release(null); await act(async () => { await blocked; });
        jest.useRealTimers();
    }
    expect(signupArrival('account-a')).toBeNull();
    expect(await readSignupDraft()).toEqual({ kind: 'image', modelId: 'cheap-image', prompt: 'My own words' });
});
