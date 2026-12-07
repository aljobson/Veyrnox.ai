/* eslint-disable @typescript-eslint/no-require-imports -- Isolated modules represent separate launches. */
jest.mock('expo-router', () => ({ SplashScreen: { preventAutoHideAsync: jest.fn(async () => undefined), hide: jest.fn() } }));

// Each isolated module represents one fresh JS launch.
let splash: typeof import('../src/lib/launchSplash');
let native: typeof import('expo-router').SplashScreen;
beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.isolateModules(() => {
        splash = require('../src/lib/launchSplash');
        native = require('expo-router').SplashScreen;
    });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test('holds once, releases once, and cancels its safety timer', () => {
    splash.holdLaunchSplash();
    splash.holdLaunchSplash();
    expect(native.preventAutoHideAsync).toHaveBeenCalledTimes(1);
    splash.releaseLaunchSplash();
    splash.releaseLaunchSplash();
    splash.holdLaunchSplash();
    jest.advanceTimersByTime(8_000);
    expect(native.hide).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
});

test('the cap holds through 7,999 ms and releases at 8,000 ms', () => {
    splash.holdLaunchSplash();
    jest.advanceTimersByTime(7_999);
    expect(native.hide).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(native.hide).toHaveBeenCalledTimes(1);
});

test('native failures do not become an unhandled rejection or crash', async () => {
    jest.mocked(native.preventAutoHideAsync).mockRejectedValueOnce(new Error('unavailable'));
    splash.holdLaunchSplash();
    await Promise.resolve();
    jest.mocked(native.hide).mockImplementationOnce(() => { throw new Error('unavailable'); });
    expect(() => splash.releaseLaunchSplash()).not.toThrow();
    expect(jest.getTimerCount()).toBe(0);
});
