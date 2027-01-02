import { ApiError, type ApiClient } from '../src/lib/api';
import { createBestCutFlow, type BestCutClip } from '../src/lib/bestCutFlow';
import { SPEECH_PATH } from '../src/lib/speechAnalysis';
import { resetNetworkState } from '../src/lib/networkState';

jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'acct', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: jest.fn().mockResolvedValue(undefined) } }));
const mockUpload = jest.fn();
jest.mock('../src/lib/uploads', () => ({ uploadSource: (...a: unknown[]) => mockUpload(...a), putFromDisk: jest.fn() }));

const quote = { credits: 3, max_seconds: 600, billing_block_seconds: 60, languages: ['en'] };
const analysis = (id: string) => ({ version: 1, assetId: id, duration: 10, provider: 'fal-scribe-v2', transcript: 'hello there my friend', language: 'en',
    chunks: [{ start: 1, end: 1.3, text: 'hello' }, { start: 1.4, end: 1.7, text: 'there' }, { start: 1.8, end: 2.1, text: 'my' }, { start: 2.2, end: 2.5, text: 'friend' }] });
const clip = (n: number, extra: Partial<BestCutClip> = {}): BestCutClip => ({ media: { id: `l-${n}`, name: 'c', kind: 'video', frames: 300, hasAudio: true, width: 0, height: 0 }, duration: 10,
    file: { file: `file:///c${n}.mp4`, size: 1000, type: 'video/mp4' } as never, ...extra });
const api = (request: jest.Mock) => ({ request }) as unknown as ApiClient;
let n = 0; const key = () => `key-${++n}`;
beforeEach(() => { resetNetworkState(); mockUpload.mockReset().mockImplementation(async () => `uploads/acct/${++n}.mp4`); });
const router = (opts: { silent?: boolean; fail?: boolean } = {}) => jest.fn(async (path: string, init?: { method?: string; body?: string }) => {
    if (path.endsWith('/preflight')) return { clips: [{ cached: false, credits: 3 }] };
    if (path.includes('/by-key/')) throw new ApiError(404, 'request_not_found');
    if (init?.method === 'POST' && path === SPEECH_PATH) {
        if (opts.fail) throw new ApiError(502, 'provider_rejected', { refunded: true, credits: 3 });
        return opts.silent ? { id: 'x', status: 'completed', speech: false, refunded: true, credits: 3 } : { id: 'x', status: 'completed', analysis: analysis('x'), credits: 3 };
    }
    throw new Error(`unexpected ${path}`);
});

test('uploads, shows exact preflight prices, then speech clips produce analyses', async () => {
    const request = router(); const seen: unknown[] = [];
    const out = await createBestCutFlow(api(request), 'acct', key).run([clip(1)], quote, new AbortController().signal, p => seen.push(p.phase));
    expect(out.inputs).toHaveLength(1); expect(out.silent).toEqual([]); expect(out.refunded).toBe(0);
    expect(seen).toEqual(expect.arrayContaining(['uploading', 'preflight', 'transcribing', 'complete']));
    const post = request.mock.calls.find(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH)!;
    expect(JSON.parse(post[1]!.body!)).toMatchObject({ expectedCredits: 3, accepts_no_speech: true, cacheOnly: false });
    const preflight = request.mock.calls.find(c => c[0].endsWith('/preflight'))!;
    expect(JSON.parse(preflight[1]!.body!)).toMatchObject({ durations: [10] });
});
test('chosen language scopes both preflight and paid start, and switching language cannot reuse the outcome', async () => {
    const request = router(); const flow = createBestCutFlow(api(request), 'acct', key), controller = new AbortController();
    await flow.run([clip(1)], quote, controller.signal, () => {}, 'es');
    const preflight = request.mock.calls.find(c => c[0].endsWith('/preflight'))!;
    expect(JSON.parse(preflight[1]!.body!)).toMatchObject({ language: 'es' });
    const firstPost = request.mock.calls.find(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH)!;
    expect(JSON.parse(firstPost[1]!.body!)).toMatchObject({ language: 'es' });
    request.mockClear();
    await flow.run([clip(1)], quote, controller.signal, () => {}, 'en');
    expect(request.mock.calls.some(c => c[0].endsWith('/preflight'))).toBe(true);
    const secondPost = request.mock.calls.find(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH)!;
    expect(JSON.parse(secondPost[1]!.body!)).toMatchObject({ language: 'en' });
    expect(mockUpload).toHaveBeenCalledTimes(1);
});
test('all clips silent: nothing to cut, net charge zero because each is refunded', async () => {
    const out = await createBestCutFlow(api(router({ silent: true })), 'acct', key).run([clip(1), clip(2)], quote, new AbortController().signal, () => {});
    expect(out.inputs).toHaveLength(0); expect(out.silent).toEqual(['l-1', 'l-2']); expect(out.refunded).toBe(6);
});
test('mixed clips keep the speech clip and drop the silent one', async () => {
    let posts = 0;
    const request = jest.fn(async (path: string, init?: { method?: string; body?: string }) => {
        if (path.endsWith('/preflight')) return { clips: [{ cached: false, credits: 3 }] };
        if (path.includes('/by-key/')) throw new ApiError(404, 'request_not_found');
        const first = ++posts === 1;
        return first ? { id: 'a', status: 'completed', analysis: analysis('a'), credits: 3 } : { id: 'b', status: 'completed', speech: false, refunded: true, credits: 3 };
    });
    const out = await createBestCutFlow(api(request), 'acct', key).run([clip(1), clip(2)], quote, new AbortController().signal, () => {});
    expect(out.inputs).toHaveLength(1); expect(out.silent).toHaveLength(1); expect(out.refunded).toBe(3);
});
test('upload failure happens before any admission: no debit request is ever sent', async () => {
    mockUpload.mockRejectedValue(new ApiError(0, 'upload_failed')); const request = router();
    await expect(createBestCutFlow(api(request), 'acct', key).run([clip(1)], quote, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'upload_failed' });
    expect(request).not.toHaveBeenCalled();
});
test('words and length never run past what the phone can play', async () => {
    const long = { ...analysis('x'), duration: 10.04, chunks: [{ start: 9.8, end: 10.03, text: 'end' }, { start: 10.03, end: 10.04, text: 'gone' }] };
    const request = jest.fn(async (path: string) => path.endsWith('/preflight') ? { clips: [{ cached: false, credits: 3 }] } : { id: 'x', status: 'completed', analysis: long, credits: 3 });
    const out = await createBestCutFlow(api(request), 'acct', key).run([clip(1)], quote, new AbortController().signal, () => {});
    expect(Math.floor(out.inputs[0].analysis.duration * 30)).toBe(300);
    expect(out.inputs[0].comparisonBlocked).toBe(true);
    expect(out.inputs[0].analysis.chunks).toEqual([{ start: 9.8, end: out.inputs[0].analysis.duration, text: 'end' }]);
});
test('a camera-roll clip the server refuses is named before any clip is charged', async () => {
    let checks = 0;
    const request = jest.fn(async (path: string, _init?: { method?: string; body?: string }) => {
        if (path.endsWith('/preflight')) { if (++checks === 3) throw new ApiError(422, 'source_unreadable'); return { clips: [{ cached: false, credits: 3 }] }; }
        return { id: 'x', status: 'completed', analysis: analysis('x'), credits: 3 };
    });
    const last = clip(3, { media: { ...clip(3).media, name: 'IMG_0003.MOV' } });
    const shown: unknown[] = [];
    await expect(createBestCutFlow(api(request), 'acct', key).run([clip(1), clip(2), last], quote, new AbortController().signal, p => shown.push(p.prices)))
        .rejects.toMatchObject({ code: 'source_unreadable', body: { clip: 'IMG_0003.MOV' } });
    expect(request.mock.calls.filter(call => call[0] === SPEECH_PATH)).toEqual([]);
    expect(shown.at(-1)).toBeUndefined(); // an empty list would read as "0 credits"
});
test('server preflight is authoritative at a device-duration billing boundary', async () => {
    const request = router();
    await createBestCutFlow(api(request), 'acct', key).run([clip(1, { duration: 60.1 })], quote, new AbortController().signal, () => {});
    const post = request.mock.calls.find(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH)!;
    expect(JSON.parse(post[1]!.body!)).toMatchObject({ duration: 60.1, expectedCredits: 3 });
});
test('a definitive provider failure surfaces the refund and allows a fresh paid retry only on another tap', async () => {
    const flow = createBestCutFlow(api(router({ fail: true })), 'acct', key);
    await expect(flow.run([clip(1)], quote, new AbortController().signal, () => {})).rejects.toMatchObject({ body: { refunded: true } });
    expect(flow.identities.get('l-1')).toEqual({ source: expect.objectContaining({ type: 'upload' }) }); // upload kept, receipt reset
});
test('rejects more than 10 clips or an overlong clip before any network call', async () => {
    const request = router(); const flow = createBestCutFlow(api(request), 'acct', key);
    await expect(flow.run(Array.from({ length: 11 }, (_, i) => clip(i)), quote, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'source_too_long' });
    await expect(flow.run([clip(1, { duration: 601 })], quote, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'source_too_long' });
    await expect(flow.run([clip(1, { duration: 301 }), clip(2, { duration: 301 })], quote, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'source_too_long' });
    expect(request).not.toHaveBeenCalled(); expect(mockUpload).not.toHaveBeenCalled();
});

test('a long clip accepts the exact per-started-minute preflight charge', async () => {
    const request = jest.fn(async (path: string, init?: { method?: string; body?: string }) => {
        if (path.endsWith('/preflight')) return { clips: [{ cached: false, credits: 9 }] };
        if (path.includes('/by-key/')) throw new ApiError(404, 'request_not_found');
        if (init?.method === 'POST' && path === SPEECH_PATH) return { id: 'x', status: 'completed', analysis: analysis('x'), credits: 9 };
        throw new Error(`unexpected ${path}`);
    });
    const long = clip(1, { duration: 146, media: { ...clip(1).media, frames: 4380 } });
    await createBestCutFlow(api(request), 'acct', key).run([long], quote, new AbortController().signal, () => {});
    const post = request.mock.calls.find(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH)!;
    expect(JSON.parse(post[1]!.body!)).toMatchObject({ duration: 146, expectedCredits: 9 });
});

test('the dedicated first free edit is accepted without pretending it is cached', async () => {
    const request = jest.fn(async (path: string, init?: { method?: string; body?: string }) => {
        if (path.endsWith('/preflight')) return { clips: [{ cached: false, free: true, paidCredits: 3, credits: 0 }] };
        if (path.includes('/by-key/')) throw new ApiError(404, 'request_not_found');
        if (init?.method === 'POST' && path === SPEECH_PATH) return { id: 'x', status: 'completed', analysis: analysis('x'), credits: 0 };
        throw new Error(`unexpected ${path}`);
    });
    await createBestCutFlow(api(request), 'acct', key).run([clip(1)], quote, new AbortController().signal, () => {});
    const post = request.mock.calls.find(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH)!;
    expect(JSON.parse(post[1]!.body!)).toMatchObject({ expectedCredits: 0, cacheOnly: false });
});

test('only one clip can consume the non-reserving first-free quote', async () => {
    const request = jest.fn(async (path: string, init?: { method?: string; body?: string }) => {
        if (path.endsWith('/preflight')) return { clips: [{ cached: false, free: true, paidCredits: 3, credits: 0 }] };
        if (path.includes('/by-key/')) throw new ApiError(404, 'request_not_found');
        if (init?.method === 'POST' && path === SPEECH_PATH) return { id: 'x', status: 'completed', analysis: analysis('x'), credits: JSON.parse(init.body!).expectedCredits };
        throw new Error(`unexpected ${path}`);
    });
    await createBestCutFlow(api(request), 'acct', key).run([clip(1), clip(2)], quote, new AbortController().signal, () => {});
    const credits = request.mock.calls.filter(c => c[1]?.method === 'POST' && c[0] === SPEECH_PATH).map(c => JSON.parse(c[1]!.body!).expectedCredits);
    expect(credits).toEqual([0, 3]);
});

test('a clip already admitted under a prior attempt is recovered by key and never charged or POSTed again', async () => {
    const request = jest.fn(async (path: string, _init?: { method?: string; body?: string }) => {
        if (path.includes('/by-key/')) return { id: 'x', status: 'completed', analysis: analysis('x'), credits: 3 };
        throw new Error(`unexpected ${path}`);
    });
    const flow = createBestCutFlow(api(request), 'acct', key);
    flow.identities.set('l-1', { source: { type: 'job', jobId: '11111111-1111-4111-8111-111111111111' }, key: 'earlier-key' });
    const seen: unknown[] = [];
    const out = await flow.run([clip(1, { file: undefined, source: { type: 'job', jobId: '11111111-1111-4111-8111-111111111111' } })], quote, new AbortController().signal, p => seen.push(p.prices));
    expect(out.inputs).toHaveLength(1);
    expect(request.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false);
    expect(seen.flat().filter(Boolean)).toEqual(expect.arrayContaining([{ cached: true, credits: 0 }]));
});

test('an ambiguous paid start stays in recovery until the same key appears, without a second POST', async () => {
    jest.useFakeTimers();
    const request = jest.fn()
        .mockResolvedValueOnce({ clips: [{ cached: false, credits: 3 }] })
        .mockRejectedValueOnce(new ApiError(0, 'network'))
        .mockRejectedValueOnce(new ApiError(404, 'request_not_found'))
        .mockRejectedValueOnce(new ApiError(404, 'request_not_found'))
        .mockResolvedValueOnce({ id: 'x', status: 'completed', analysis: analysis('x'), credits: 3 });
    const pending = createBestCutFlow(api(request), 'acct', key).run([clip(1)], quote, new AbortController().signal, () => {});
    await jest.advanceTimersByTimeAsync(3000);
    await expect(pending).resolves.toMatchObject({ inputs: [expect.objectContaining({ mediaId: 'l-1' })] });
    expect(request.mock.calls.filter(call => call[0] === SPEECH_PATH && call[1]?.method === 'POST')).toHaveLength(1);
    expect(request.mock.calls.filter(call => call[0].includes('/by-key/'))).toHaveLength(3);
});

test('the AI-sharing consent is asked through the prompt the sheet supplies', async () => {
    const { aiConsent } = jest.requireMock('../src/lib/aiConsentStore');
    const ask = jest.fn(async () => true);
    await createBestCutFlow(api(router()), 'acct', key).run([clip(1)], quote, new AbortController().signal, () => {}, 'auto', ask);
    expect(aiConsent.ensure).toHaveBeenCalledWith(SPEECH_PATH, 'POST', ask);
});

test.each(['x', 'different'])('a known job mismatch only vetoes the optional comparison (%s)', async jobId => {
    const out = await createBestCutFlow(api(router()), 'acct', key).run(
        [clip(1, {source:{type:'job', jobId}})], quote, new AbortController().signal, () => {});
    expect(out.inputs[0].analysis.assetId).toBe('x');
    expect(!!out.inputs[0].comparisonBlocked).toBe(jobId !== 'x');
});

test('real iOS Camera Roll .mov uploads as compatible video/mp4 and reports advancing non-zero progress', async () => {
    const request = router();
    const fractions: { phase: string; fraction: number }[] = [];
    const movClip = clip(1, {
        media: { id: 'l-mov1', name: 'IMG_0203.mov', kind: 'video', frames: 420, hasAudio: true, width: 1080, height: 1920 },
        duration: 14,
        file: { file: 'file:///project/l-mov1.mov', size: 12_000_000, type: 'video/quicktime' } as never,
    });
    await createBestCutFlow(api(request), 'acct', key).run([movClip], quote, new AbortController().signal, p => fractions.push({ phase: p.phase, fraction: p.fraction }));
    expect(mockUpload).toHaveBeenCalledWith(expect.anything(), { uri: 'file:///project/l-mov1.mov', size: 12_000_000 }, 'video/mp4', expect.any(Function), expect.anything(), expect.anything());
    const preflightEntry = fractions.find(e => e.phase === 'preflight');
    const transcribingEntry = fractions.find(e => e.phase === 'transcribing');
    expect(preflightEntry!.fraction).toBeGreaterThan(0.25);
    expect(transcribingEntry!.fraction).toBeGreaterThan(preflightEntry!.fraction);
});

test('structured 503 request_unavailable with confirmed 404 fails fast instead of looping in pollSpeech', async () => {
    const request = jest.fn()
        .mockResolvedValueOnce({ clips: [{ cached: false, credits: 3 }] })
        .mockRejectedValueOnce(new ApiError(503, 'request_unavailable', { error: 'request_unavailable' }))
        .mockRejectedValueOnce(new ApiError(404, 'request_not_found'));
    await expect(createBestCutFlow(api(request), 'acct', key).run([clip(1)], quote, new AbortController().signal, () => {}))
        .rejects.toMatchObject({ status: 503, code: 'request_unavailable' });
    expect(request.mock.calls.filter(call => call[0].includes('/by-key/'))).toHaveLength(1);
});
test('a project clip over the upload limit is refused with its size before anything is uploaded or priced', async () => {
    const request = router(), big = clip(2, { file: { file: 'file:///big.mov', size: 214 * 1024 * 1024, type: 'video/mp4' } as never });
    await expect(createBestCutFlow(api(request), 'acct', key).run([clip(1), big], quote, new AbortController().signal, () => {}))
        .rejects.toMatchObject({ code: 'source_too_large', body: { size_mb: 214, max_mb: 100 } });
    expect(mockUpload).not.toHaveBeenCalled(); expect(request).not.toHaveBeenCalled();
});
