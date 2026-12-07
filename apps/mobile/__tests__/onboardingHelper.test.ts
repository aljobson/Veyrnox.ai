import { openFirstRun, openSignedIn } from '../tests/helpers';
import type { App, Screen } from 'e2e';
import type { Device } from '@e2e-dev/mobile';

// 'intro' is the first-run intro, 'sign-in' the plain sign-in screen with the demo button and 'guest' the signed-out
// preview an earlier spec can leave behind.
type Stage = 'alert' | 'home' | 'language' | 'intro' | 'sign-in' | 'consent' | 'welcome' | 'start' | 'guest' | 'loading';
let stage: Stage, checked: boolean, firstRunDone: boolean, builtInBundle: boolean;
const taps: string[] = [];
const resetCalls: string[] = [];
const app = {
    open: jest.fn(async () => { resetCalls.push('open'); }),
    restart: jest.fn(async () => { resetCalls.push('restart'); builtInBundle = false; stage = firstRunDone ? 'sign-in' : 'language'; }),
    clearState: jest.fn(async () => { resetCalls.push('clearState'); firstRunDone = false; stage = 'language'; }),
} as unknown as App;
const device = { clearKeychain: jest.fn(async () => { resetCalls.push('clearKeychain'); }) } as unknown as Device;
const target = (role: string, name: string, options?: { selected?: boolean }) => ({
    isVisible: async () => name === 'Explore' ? stage === 'home' && options?.selected === true
        : name === 'English' ? stage === 'language'
        : name === 'Personalise my studio' || name === 'I already have an account' ? stage === 'intro'
        : role === 'checkbox' ? stage === 'sign-in'
        : name === 'Preview with demo data' ? stage === 'sign-in' && !builtInBundle
        : name === 'Decline' ? stage === 'consent'
        : name === 'Skip' ? stage === 'welcome'
        : name === 'Skip for now' ? stage === 'start'
        : name === 'Playing, creating and buying need an account.' ? stage === 'guest'
        : name === 'Apple Account Verification' || name === 'Not Now' ? stage === 'alert' : false,
    isChecked: async () => checked,
    tap: async () => {
        taps.push(name);
        if (role === 'checkbox') checked = true;
        else if (name === 'Continue') stage = firstRunDone ? 'sign-in' : 'intro';
        else if (name === 'I already have an account') firstRunDone = true;
        else if (name === 'Preview with demo data') { stage = 'home'; setTimeout(() => { stage = 'consent'; }, 750); }
        else if (name === 'Decline') stage = 'welcome';
        else if (name === 'Skip') stage = 'start';
        else if (name === 'Skip for now') stage = 'home';
        else if (name === 'Not Now') stage = 'home';
    },
});
const screen = { getByRole: target, getByText: (name: string) => target('text', name) } as unknown as Screen;
const SIGN_IN_TAPS = ['I am 18 or older and agree to the Terms and Privacy Policy.', 'Preview with demo data', 'Decline', 'Skip', 'Skip for now'];
beforeEach(() => {
    jest.useFakeTimers(); stage = 'language'; checked = false; firstRunDone = false; builtInBundle = false; taps.length = 0; resetCalls.length = 0;
    jest.mocked(app.open).mockClear(); jest.mocked(app.restart).mockClear(); jest.mocked(app.clearState).mockClear();
    jest.mocked(device.clearKeychain).mockClear();
});
afterEach(() => jest.useRealTimers());
test('takes the intro to the plain sign-in screen, signs in with demo data and waits through momentary Explore', async () => {
    let done = false;
    const pending = openSignedIn(app, screen).then(() => { done = true; });
    await jest.advanceTimersByTimeAsync(1500);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(20_000); await pending;
    expect(taps).toEqual(['English', 'Continue', 'I already have an account', ...SIGN_IN_TAPS]);
    expect(app.restart).toHaveBeenCalledTimes(1);
    expect(stage).toBe('home');
});
test('already signed in still requires two seconds of stable selected Explore', async () => {
    stage = 'home'; let done = false;
    const pending = openSignedIn(app, screen).then(() => { done = true; });
    await jest.advanceTimersByTimeAsync(1999); expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1); await pending;
    expect(done).toBe(true); expect(taps).toEqual([]);
});
test('a guest preview left by an earlier spec is reset through the keychain and app state', async () => {
    stage = 'guest';
    const pending = openSignedIn(app, screen, undefined, device);
    await jest.advanceTimersByTimeAsync(30_000); await pending;
    expect(resetCalls.slice(1, 4)).toEqual(['clearKeychain', 'clearState', 'open']);
    expect(stage).toBe('home');
});
test('an Apple Account Verification system alert is dismissed with Not Now, never Settings', async () => {
    stage = 'alert';
    const pending = openSignedIn(app, screen);
    await jest.advanceTimersByTimeAsync(5_000); await pending;
    expect(taps).toEqual(['Not Now']);
    expect(stage).toBe('home');
});
test('a sign-in screen without the demo button (built-in bundle) is restarted to load from Metro', async () => {
    stage = 'sign-in'; firstRunDone = true; builtInBundle = true;
    const pending = openSignedIn(app, screen);
    await jest.advanceTimersByTimeAsync(30_000); await pending;
    expect(app.restart).toHaveBeenCalledTimes(1);
    expect(taps).toEqual(SIGN_IN_TAPS);
    expect(stage).toBe('home');
});
test('a guest preview without a device fails instead of looping', async () => {
    stage = 'guest';
    await expect(openSignedIn(app, screen)).rejects.toThrow('pass device');
});
test('fresh first-run helper clears keychain then local state, opens the app, and stops at the intro', async () => {
    let done = false;
    const pending = openFirstRun(app, device, screen).then(() => { done = true; });
    await jest.advanceTimersByTimeAsync(3000); await pending;
    expect(done).toBe(true);
    expect(resetCalls.slice(0, 3)).toEqual(['clearKeychain', 'clearState', 'open']);
    expect(taps).toEqual(['English', 'Continue']);
    expect(stage).toBe('intro');
});
test('missing onboarding and home screens fail within the overall timeout', async () => {
    stage = 'loading';
    const check = expect(openSignedIn(app, screen)).rejects.toThrow('within 180 seconds');
    await jest.advanceTimersByTimeAsync(180_000); await check;
});

test('a deep link accepts the iOS "Open in Veyrnox.ai?" prompt and only taps Open', async () => {
    const { openDeepLink } = jest.requireActual('../tests/helpers');
    const taps: string[] = [];
    let prompt = true;
    const target = (name: string) => ({
        isVisible: async () => (name === 'Open in “Veyrnox.ai”?' || name === 'Open') && prompt,
        tap: async () => { taps.push(name); prompt = false; },
    });
    const linkScreen = { getByText: target, getByRole: (_role: string, name: string) => target(name) } as unknown as Screen;
    const opened: string[] = [];
    const linkDevice = { openLink: async (url: string) => { opened.push(url); } } as unknown as Device;
    await openDeepLink(linkDevice, linkScreen, 'ai.veyrnox.app://create');
    expect(opened).toEqual(['ai.veyrnox.app://create']);
    expect(taps).toEqual(['Open']);
});
