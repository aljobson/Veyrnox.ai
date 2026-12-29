// Development stand-in for the Create Best Cut routes (ADR-0334). MOCK_BEST_CUT=on to enable, =silent for the no-speech path.
const PATH = '/api/v1/editor/speech-analyses';
const analysis = (duration, assetId) => {
    const words = (text, start) => text.split(' ').map((word, i) => ({ start: +(start + i * .35).toFixed(2), end: +(start + i * .35 + .3).toFixed(2), text: word }));
    const chunks = [...words('Welcome to my channel um today.', .6), ...words('Welcome to my channel today we cook pasta.', 4.2), ...words('Add the salt and stir the pot.', 8.4)].filter(c => c.end < duration);
    return { version: 1, assetId, duration, provider: 'fal-scribe-v2', transcript: chunks.map(c => c.text).join(' '), language: 'en', chunks };
};
export function mockBestCut(method, path, search, body, state, mode) {
    if (!mode || !path.startsWith(PATH)) return null;
    const bestCut = new URLSearchParams(search).get('capability') === 'best-cut';
    if (path === `${PATH}/quote` && method === 'GET') return { status: 200, body: {
        credits: 3, max_seconds: bestCut ? 600 : 60, languages: ['en', 'es'],
        ...(bestCut ? { billing_block_seconds: 60, source_types: ['job', 'upload'] } : {}),
    } };
    // Mirror paid preflight and retry semantics without ever making a provider call.
    const cache = state.speechCache ??= new Map();
    const requests = state.speechRequests ??= new Map();
    const key = (source, duration) => JSON.stringify([source?.type, source?.jobId ?? source?.key, duration, body.language || 'auto', mode]);
    const price = (source, duration) => {
        const cached = cache.has(key(source, duration));
        return { cached, credits: cached ? 0 : 3 * Math.ceil(duration / 60) };
    };
    const missing = { status: 404, body: { error: 'request_not_found' } };
    if (path.startsWith(`${PATH}/by-key/`)) return requests.get(path.split('/').at(-1)) ?? missing;
    if (path === `${PATH}/preflight` && method === 'POST') {
        if (!Array.isArray(body.sources) || !body.sources.length || !Array.isArray(body.durations)
            || body.sources.length !== body.durations.length || body.durations.some(n => !Number.isFinite(n) || n <= 0 || n > 600)) {
            return { status: 400, body: { error: 'invalid_request' } };
        }
        return { status: 200, body: { clips: body.sources.map((source, i) => price(source, body.durations[i])) } };
    }
    if (path === PATH && method === 'POST') {
        if (requests.has(body.idempotencyKey)) return requests.get(body.idempotencyKey);
        const { duration, source, idempotencyKey } = body;
        const assetId = source?.jobId ?? source?.key;
        if (!assetId || !idempotencyKey || !Number.isFinite(duration) || duration <= 0 || duration > 600) return { status: 400, body: { error: 'invalid_request' } };
        const { credits, cached } = price(source, duration);
        if (body.expectedCredits !== credits || (body.cacheOnly && !cached)) return { status: 409, body: { error: 'price_changed', credits } };
        const result = { id: `mock-${idempotencyKey}`, status: 'completed', credits };
        if (mode === 'silent') Object.assign(result, { speech: false, refunded: true });
        else {
            const identity = key(source, duration);
            if (!cached) cache.set(identity, analysis(duration, assetId));
            result.analysis = cache.get(identity);
            state.balance -= credits;
        }
        const response = { status: 200, body: result };
        requests.set(idempotencyKey, response);
        return response;
    }
    return null;
}
