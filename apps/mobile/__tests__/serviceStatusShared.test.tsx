import { act } from 'react';
import { AppState } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { POLL_OK_MS, useServiceStatus } from '../src/lib/serviceStatus';

let root: Root, seen: Record<string, string>;
const fetchMock = jest.fn();
function Banner({ id }: { id: string }) { seen[id] = useServiceStatus(); return null; }
const stack = (...ids: string[]) => <>{ids.map(id => <Banner key={id} id={id} />)}</>;
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); seen = {};
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) });
    (globalThis as any).fetch = fetchMock; root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('five open screens share one check', async () => {
    await act(async () => root.render(stack('a', 'b', 'c', 'd', 'e')));
    await wait(2000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wait(POLL_OK_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
});
test('every open screen hears about an outage, and so does one opened during it', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'degraded' }) });
    await act(async () => root.render(stack('a', 'b')));
    await wait(2000);
    expect(seen).toEqual({ a: 'degraded', b: 'degraded' });
    await act(async () => root.render(stack('a', 'b', 'c')));
    expect(seen.c).toBe('degraded');
});
test('closing one screen keeps the check going, and closing the last stops it', async () => {
    await act(async () => root.render(stack('a', 'b')));
    await act(async () => root.render(stack('a')));
    await wait(2000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => root.render(stack()));
    await wait(POLL_OK_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});
