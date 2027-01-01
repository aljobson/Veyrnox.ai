import { ApiError } from '../src/lib/api';
import { createCheckinStatusReader } from '../src/lib/checkinStatus';

test.each([401, 403, 404, 409, 429])('status %s stops all retries until a new UTC day', async status => {
    let clock = Date.parse('2026-10-23T12:00:00Z');
    const fetch = jest.fn(async () => { throw new ApiError(status, 'account_unavailable'); });
    const reader = createCheckinStatusReader(fetch, () => clock);
    await reader.read();
    for (let i = 0; i < 30; i++) { clock += 60_000; await reader.read(); }
    expect(fetch).toHaveBeenCalledTimes(1); expect(reader.due()).toBe(false);
    clock += 86400000; await reader.read(); expect(fetch).toHaveBeenCalledTimes(2);
});
test.each([new ApiError(503, 'checkin_unavailable'), new ApiError(0, 'network')])('only network/5xx retries with a finite backoff budget: %s', async error => {
    let clock = Date.parse('2026-10-23T12:00:00Z');
    const fetch = jest.fn(async () => { throw error; });
    const reader = createCheckinStatusReader(fetch, () => clock);
    await reader.read();
    for (const delay of [60_000, 120_000, 240_000]) {
        const before = fetch.mock.calls.length;
        clock += delay - 1; await reader.read(); expect(fetch).toHaveBeenCalledTimes(before);
        clock++; await reader.read(); expect(fetch).toHaveBeenCalledTimes(before + 1);
    }
    clock += 3600000; await reader.read(); expect(fetch).toHaveBeenCalledTimes(4);
});
test('a successful or disabled status is reused without fetching again', async () => {
    const fetch = jest.fn(async () => null);
    const reader = createCheckinStatusReader(fetch);
    await reader.read(); await reader.read();
    expect(fetch).toHaveBeenCalledTimes(1);
});
test('a plan confirmed while the first read is still out gets one more read, only when that answer was none', async () => {
    const waiting: ((value: never) => void)[] = [];
    const fetchStatus = jest.fn(() => new Promise<never>(resolve => { waiting.push(resolve); }));
    const reader = createCheckinStatusReader(fetchStatus);
    const first = reader.read(); await Promise.resolve();
    reader.renew(); waiting[0](null as never); await new Promise(resolve => setImmediate(resolve));
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    waiting[1]({ claimed_today: false } as never);
    expect(await first).toEqual({ claimed_today: false });
    const other = createCheckinStatusReader(fetchStatus), second = other.read(); await Promise.resolve();
    other.renew(); waiting[2]({ claimed_today: true } as never); await second;
    expect(fetchStatus).toHaveBeenCalledTimes(3);
});
