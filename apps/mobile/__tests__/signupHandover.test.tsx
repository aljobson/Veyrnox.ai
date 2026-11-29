import { act } from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRoot, type Root } from 'test-renderer';
import { FirstRunGate } from '../src/components/FirstRunGate';
import { firstRunDestination, isFirstRunPending } from '../src/lib/firstRunPending';
import { loadFirstOnboarding } from '../src/lib/firstProfileStore';
import { markWelcomeSeen } from '../src/lib/markWelcomeSeen';
import { claimSignupDraft } from '../src/lib/signupClaim';
import { markSignupArrivalOpened, signupArrival, signupArrived } from '../src/lib/signupDraft';

declare const __dirname: string;
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockPathname = '/';
jest.mock('expo-router', () => ({
    usePathname: () => mockPathname,
    useRootNavigationState: () => ({ key: 'root' }),
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: jest.fn() }; const task = { user: 'account-a', gen: 1, current: () => true }; return { useAuth: () => ({ api, beginSessionTask: () => task }) }; });
jest.mock('../src/lib/firstRunPending', () => ({ firstRunDestination: jest.fn(), isFirstRunPending: jest.fn(), useFirstRunUser: () => 'account-a' }));
jest.mock('../src/lib/firstProfileStore', () => ({ loadFirstOnboarding: jest.fn() }));
jest.mock('../src/lib/markWelcomeSeen', () => ({ markWelcomeSeen: jest.fn(async () => undefined) }));
jest.mock('../src/lib/preAuthOnboarding', () => ({ applyPendingPreAuthOnboarding: jest.fn(async () => false) }));
jest.mock('../src/lib/signupClaim', () => ({ claimSignupDraft: jest.fn(async () => undefined) }));
jest.mock('../src/lib/signupDraft', () => ({
    signupArrival: jest.fn(() => null),
    signupArrived: jest.fn(() => false),
    markSignupArrivalOpened: jest.fn(),
}));

let root: Root;
const mount = async () => { await act(async () => root.render(<FirstRunGate />)); };
const arrive = () => {
    jest.mocked(signupArrival).mockReturnValue({ modelId: 'cheap-image' });
    jest.mocked(signupArrived).mockReturnValue(true);
};

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    mockPathname = '/';
    jest.clearAllMocks();
    jest.mocked(firstRunDestination).mockResolvedValue(null);
    jest.mocked(isFirstRunPending).mockReturnValue(false);
    jest.mocked(signupArrival).mockReturnValue(null);
    jest.mocked(signupArrived).mockReturnValue(false);
    jest.mocked(loadFirstOnboarding).mockResolvedValue({ completed: false } as never);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('opens Create for the words kept at sign-up, with no prompt in the route, instead of the questions', async () => {
    arrive();
    await mount();
    expect(claimSignupDraft).toHaveBeenCalledWith('account-a', expect.any(Function));
    expect(markWelcomeSeen).toHaveBeenCalled();
    expect(jest.mocked(markWelcomeSeen).mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(firstRunDestination).mock.invocationCallOrder[0]);
    expect(markSignupArrivalOpened).toHaveBeenCalledWith('account-a');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId: 'cheap-image' } });
    expect(loadFirstOnboarding).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
});

test('waits behind the consent screen', async () => {
    arrive();
    jest.mocked(firstRunDestination).mockResolvedValue('/analytics-consent');
    await mount();
    expect(mockReplace).toHaveBeenCalledWith('/analytics-consent');
    expect(mockPush).not.toHaveBeenCalled();
    expect(markSignupArrivalOpened).not.toHaveBeenCalled();
});

test('does not cover Create with the account questions later in the same launch', async () => {
    jest.mocked(signupArrived).mockReturnValue(true);
    mockPathname = '/create/cheap-image';
    await mount();
    expect(loadFirstOnboarding).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
});

test('without kept words the account questions behave as before', async () => {
    await mount();
    expect(markWelcomeSeen).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/first-run');
});

test('the handover sits inside the second-factor and 18+ gates, and sign-out forgets the draft', () => {
    const read = (...p: string[]) => readFileSync(join(__dirname, '..', 'src', ...p), 'utf8');
    const layout = read('app', '(app)', '_layout.tsx');
    const age = layout.indexOf('<AgeConfirmationGate>');
    expect(layout.indexOf('<MfaGate')).toBeLessThan(age);
    expect(layout.indexOf('<FirstRunGate />')).toBeGreaterThan(age);
    expect(layout.indexOf('<FirstRunGate />')).toBeLessThan(layout.indexOf('</AgeConfirmationGate>'));
    const signOut = read('auth', 'AuthProvider.tsx').split('const signOut = useCallback')[1]!.split('const value')[0]!;
    expect(signOut).toContain('forgetSignupDraft()');
});

test('sign-in from Create opens email on sign-up, and preview offers Create only behind the switch', () => {
    const read = (...p: string[]) => readFileSync(join(__dirname, '..', 'src', 'app', ...p), 'utf8');
    expect(read('sign-in.tsx')).toContain("params: { mode: 'signUp' }");
    expect(read('email.tsx')).toContain("=== 'signUp' ? 'signUp' : 'signIn'");
    expect(read('preview.tsx')).toMatch(/firstRunEnabled\(\)[\s\S]{0,200}'\/try-create'/);
});
