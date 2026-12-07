import { act } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { ApiError } from '../src/lib/api';
import { BestCutEntry } from '../src/components/editor/BestCutEntry';
import { useBestCutAvailability } from '../src/components/editor/useBestCutAvailability';
import { rawText, t } from '../src/lib/i18n';

void [ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View];
jest.setTimeout(30000);
const mockRequest = jest.fn();
const mockApi = { request: mockRequest };
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: () => ({ current: () => true }) }) }));

const quote = { credits: 5, max_seconds: 600, billing_block_seconds: 60, languages: ['en'], source_types: ['job', 'upload'] };
let root: Root;
let seen: ReturnType<typeof useBestCutAvailability>;
function Harness() { seen = useBestCutAvailability(mockApi as never); return null; }
const buttons = (key: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === rawText(t(key)) && typeof n.props.onClick === 'function');
const shows = (key: string) => root.container.queryAll(n => n.children.includes(t(key))).length > 0;
// Each retry is scheduled only after the failed call settles, so time moves in steps.
async function advance(ms: number) { for (let left = ms; left > 0; left -= 1000) await act(async () => { jest.advanceTimersByTime(1000); }); }

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    process.env.EXPO_PUBLIC_BEST_CUT_ENABLED = 'true';
    jest.useFakeTimers(); mockRequest.mockReset(); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); delete process.env.EXPO_PUBLIC_BEST_CUT_ENABLED; });

test('a price check that fails once is retried instead of hiding Best Cut for good', async () => {
    mockRequest.mockRejectedValueOnce(new ApiError(429, 'rate_limited')).mockResolvedValue(quote);
    await act(async () => root.render(<Harness />));
    expect(seen.quote).toBeNull();
    await advance(5000);
    expect(seen.quote).toEqual(quote);
    expect(seen.status).toBe('ready');
});

test('a server that has Best Cut off is not retried', async () => {
    mockRequest.mockRejectedValue(new ApiError(501, 'speech_cut_unavailable'));
    await act(async () => root.render(<Harness />));
    await advance(60000);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(seen.status).toBe('off');
    expect(seen.quote).toBeNull();
});

test('after repeated failures the Editor-home card says so and Retry price brings Best Cut back', async () => {
    mockRequest.mockRejectedValue(new ApiError(503, 'quote_unavailable'));
    await act(async () => root.render(<BestCutEntry />));
    await advance(60000);
    expect(shows('editorSpeech.unavailable')).toBe(true);
    expect(buttons('bestCut.title')).toHaveLength(0);
    const calls = mockRequest.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    mockRequest.mockResolvedValue(quote);
    const retry = buttons('app.smartCut.native.analyse.quoteRetry');
    expect(retry).toHaveLength(1);
    await act(async () => retry[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockRequest.mock.calls.length).toBe(calls + 1);
    expect(shows('editorSpeech.unavailable')).toBe(false);
    expect(buttons('bestCut.title')).toHaveLength(1);
});
