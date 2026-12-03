// Development previews of music video (ADR-0381). Never imported by the app.
// POST /__mock/music-video?flag=off|on&submit=ok|lost|poor&list=ok|down&text=ok|refused sets what the routes answer.
import { randomUUID } from 'node:crypto';
const SHOT = 23, JOIN = 67;
const id = (n) => `ab000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const shot = (video, ordinal, state = 'succeeded', over = {}) => ({ ordinal, job_id: id(video * 10 + ordinal), state, error_code: null, credits: SHOT, refunded: false, reused: false, ...over });
function made(n, title, status, shots, join, minutes, over = {}) {
    const bought = shots.filter((s) => !s.reused);
    const charge = (kind, ordinal, credits) => ({ kind, ordinal, type: 'debit', credits, created_at: at(minutes) });
    const refund = (kind, ordinal, credits) => ({ kind, ordinal, type: 'refund', credits, created_at: at(minutes - 3) });
    const receipt = [...bought.map((s) => charge('shot', s.ordinal, SHOT)), charge('join', null, JOIN), ...bought.filter((s) => s.refunded).map((s) => refund('shot', s.ordinal, SHOT)), ...(join.refunded ? [refund('join', null, JOIN)] : [])];
    const sum = (type) => receipt.filter((l) => l.type === type).reduce((a, l) => a + l.credits, 0);
    return { id: id(n), idempotency_key: `mvp-mock-${n}-000000`, status, aspect: '9:16', length_seconds: shots.length * 8 - 1, song_title: title, redo_of: null, created_at: at(minutes), shots,
        join: { job_id: id(n * 10 + 9), state: join.state, refunded: !!join.refunded }, receipt, charged_credits: sum('debit'), refunded_credits: sum('refund'), can_cancel: status === 'debited', can_redo: ['failed', 'stored'].includes(status), ...over };
}
const seed = () => [
    made(1, 'Midnight Keys', 'debited', [shot(1, 1), shot(1, 2, 'running'), shot(1, 3, 'queued')], { state: 'queued' }, 4),
    made(2, 'Neon Guitar', 'joining', [shot(2, 1), shot(2, 2)], { state: 'running' }, 12),
    made(3, 'Midnight Keys', 'stored', [shot(3, 1), shot(3, 2)], { state: 'succeeded' }, 90),
    made(4, 'Neon Guitar', 'failed', [shot(4, 1), shot(4, 2)], { state: 'failed', refunded: true }, 200),
    made(5, null, 'failed', [shot(5, 1), shot(5, 2, 'failed', { refunded: true, error_code: 'provider_moderation' })], { state: 'failed', refunded: true }, 400),
    made(6, 'Midnight Keys', 'cancelled', [shot(6, 1, 'running'), shot(6, 2, 'failed', { refunded: true, error_code: 'user_cancelled' })], { state: 'failed', refunded: true }, 700, { can_redo: false }),
];
const state = { videos: seed(), quotes: new Map(), keys: new Map(), mode: { flag: 'on', submit: 'ok', list: 'ok', text: 'ok' } };

/** The jobs of every press, as GET /jobs lists them: the shots and the join, each naming its press. */
export const musicVideoJobs = () => state.videos.flatMap((v) => [
    ...v.shots.map((s) => ({ job_id: s.job_id, state: s.state, refunded: s.refunded, credits: s.credits, model_id: 'veo-3.1-lite-kie', created_at: v.created_at, has_asset: s.state === 'succeeded', label: 'A shot', music_video: { id: v.id, part: 'shot', ordinal: s.ordinal, song_title: v.song_title } })),
    { job_id: v.join.job_id, state: v.join.state, refunded: v.join.refunded, credits: JOIN, model_id: 'editor-server-render', created_at: v.created_at, has_asset: v.join.state === 'succeeded', label: 'Music video', music_video: { id: v.id, part: 'join', ordinal: null, song_title: v.song_title } },
]);
/** GET /jobs/:id says nothing of the press, as the server's does not. */
export const musicVideoJob = (jobId) => {
    const job = musicVideoJobs().find((j) => j.job_id === jobId);
    return job && { state: job.state, credits: job.credits, model_id: job.model_id, refunded: job.refunded, ...(job.state === 'failed' ? { error_code: 'provider_timeout' } : {}) };
};

export function mockMusicVideo(req, res, url, body, send) {
    if (url.pathname === '/__mock/music-video') {
        for (const [k, v] of url.searchParams) if (k in state.mode) state.mode[k] = v;
        if (url.searchParams.has('reset')) state.videos = seed();
        if (url.searchParams.get('videos') === 'none') state.videos = [];
        send(res, 200, state.mode); return true;
    }
    if (!url.pathname.startsWith('/api/v1/music/videos')) return false;
    const [first, second] = url.pathname.split('/').slice(5);
    const off = () => state.mode.flag === 'off' && (send(res, 404, { error: 'music_video_unavailable' }), true);
    if (first === 'song') {
        if (off()) return true;
        const version = url.searchParams.get('version_id');
        if (!version) send(res, 400, { error: 'invalid_request' });
        else if (version.endsWith('2')) send(res, 404, { error: 'song_not_eligible' });
        else send(res, 200, { duration_ms: 60_000, lyrics: '[Verse]\nKeys in the dark\nThe street lights hum\nI hear you far away\nAnd morning never comes' });
        return true;
    }
    if (first === 'quote' || first === 'redo-quote') {
        if (off()) return true;
        if (state.mode.text === 'refused') { send(res, 422, { error: 'text_refused', field: 'shot', ordinal: first === 'quote' ? 2 : body.ordinals[0] ?? 1 }); return true; }
        const source = state.videos.find((v) => v.id === body.request_id);
        const all = source ? source.shots.map((s) => s.ordinal) : body.shots.map((_, i) => i + 1);
        const bought = source ? body.ordinals : all;
        const lines = [...bought.map((ordinal) => ({ kind: 'shot', ordinal, credits: SHOT })), { kind: 'join', credits: JOIN }];
        const total = lines.reduce((a, l) => a + l.credits, 0), quote_id = randomUUID();
        state.quotes.set(quote_id, { source, body, all, bought });
        const balance = state.mode.submit === 'poor' ? 12 : 1204;
        send(res, 200, { quote_id, shots: all.length, shot_credits: SHOT, join_credits: JOIN, total_credits: total, lines, balance, affordable: balance >= total, expires_at: new Date(Date.now() + 300_000).toISOString(), ...(source ? { reused: all.filter((n) => !bought.includes(n)) } : {}) });
        return true;
    }
    if (first === 'submit') {
        if (off()) return true;
        const { source, body: asked, all, bought } = state.quotes.get(body.quote_id) ?? {};
        if (!all) { send(res, 404, { error: 'not_found' }); return true; }
        let video = state.keys.get(body.idempotency_key);
        if (!video) {
            const n = 100 + state.videos.length;
            video = made(n, source?.song_title ?? 'Midnight Keys', 'debited', all.map((o) => (bought.includes(o) ? shot(n, o, o === bought[0] ? 'running' : 'queued') : { ...source.shots[o - 1], reused: true })), { state: 'queued' }, 0,
                { idempotency_key: body.idempotency_key, redo_of: source?.id ?? null, aspect: asked.aspect ?? source?.aspect, length_seconds: asked.length_seconds ?? source?.length_seconds });
            state.videos.unshift(video); state.keys.set(body.idempotency_key, video);
        }
        if (state.mode.submit === 'lost') { state.mode.submit = 'ok'; send(res, 503, { error: 'music_video_acceptance_unknown' }); return true; }
        send(res, 202, { request_id: video.id, shot_job_ids: video.shots.map((s) => s.job_id), join_job_id: video.join.job_id, total_credits: video.charged_credits, balance_after: 1000 });
        return true;
    }
    if (!first) {
        if (state.mode.list === 'down') { send(res, 502, { error: 'temporarily_unavailable' }); return true; }
        const limit = Number(url.searchParams.get('limit') ?? 10), before = url.searchParams.get('before');
        const start = before ? state.videos.findIndex((v) => v.id === before) + 1 : 0, page = state.videos.slice(start, start + limit);
        send(res, 200, { videos: page, next_before: start + limit < state.videos.length ? page.at(-1).id : null });
        return true;
    }
    const video = state.videos.find((v) => v.id === first);
    if (!video) { send(res, 404, { error: 'not_found' }); return true; }
    if (second === 'cancel') {
        video.status = 'cancelled'; video.can_cancel = false; video.join = { ...video.join, state: 'failed', refunded: true };
        video.shots = video.shots.map((s) => (s.state === 'queued' ? { ...s, state: 'failed', refunded: true, error_code: 'user_cancelled' } : s));
        send(res, 200, { cancelled: true, replayed: false, refunded: 2, still_running: video.shots.filter((s) => s.state === 'running').length });
    } else send(res, 200, video);
    return true;
}
