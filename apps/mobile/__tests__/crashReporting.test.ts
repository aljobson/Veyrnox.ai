import * as Sentry from '@sentry/react-native';

jest.mock('@sentry/react-native', () => ({
    init: jest.fn(),
    captureMessage: jest.fn(),
    captureException: jest.fn(),
    wrap: jest.fn((component: unknown) => component),
}));
jest.mock('expo-device', () => ({ isDevice: true }));

const originalDev = __DEV__;
const originalDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const component = () => null;

afterEach(() => {
    (globalThis as any).__DEV__ = originalDev;
    if (originalDsn === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    else process.env.EXPO_PUBLIC_SENTRY_DSN = originalDsn;
    jest.clearAllMocks();
});

test('development leaves the root unwrapped when crash reporting is intentionally off', () => {
    (globalThis as any).__DEV__ = true;
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    jest.isolateModules(() => {
        const crash = require('../src/lib/crash') as typeof import('../src/lib/crash');
        expect(crash.initCrashReporting()).toBe(false);
        expect(crash.withCrashReporting(component)).toBe(component);
    });
    expect(Sentry.wrap).not.toHaveBeenCalled();
});

test('release wraps the root after Sentry has initialized', () => {
    (globalThis as any).__DEV__ = false;
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@example.com/1';
    jest.isolateModules(() => {
        const crash = require('../src/lib/crash') as typeof import('../src/lib/crash');
        expect(crash.initCrashReporting()).toBe(true);
        expect(crash.withCrashReporting(component)).toBe(component);
    });
    expect(Sentry.init).toHaveBeenCalledTimes(1);
    expect(Sentry.wrap).toHaveBeenCalledWith(component);
});
