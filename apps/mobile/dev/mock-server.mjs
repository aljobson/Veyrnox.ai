#!/usr/bin/env node
import { mockCommerce } from './mockCommerce.mjs';
import { mockInbox } from './mockInbox.mjs';
// Local stand-in for Supabase Auth and the /api/v1 routes the app uses, so every signed-in screen can be
// previewed in the simulator without an account. Development only: `node dev/mock-server.mjs` (port 8799).
import { mockSocialUploads, uploadsEnabled, validateUploadMedia } from './mockSocialUploads.mjs';
import { mockQaJobs, qaAsset, qaAssetKind } from './mockQaJobs.mjs';
import { mockMusicRemix, mockMusicRemixSongs } from './mockMusicRemix.mjs';
import { mockPlaylists } from './mockPlaylists.mjs';
import { mockMusicVideo, musicVideoJob, musicVideoJobs } from './mockMusicVideo.mjs';
import { mockSecurity } from './mockSecurityFixtures.mjs';
import { mockWins } from './mockWins.mjs';
import { mockCheckin } from './mockCheckin.mjs';
import { mockBestCut } from './mockBestCut.mjs';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = Number(process.env.MOCK_PORT || 8799);
const analyticsDepth = process.env.MOCK_PUBLISH_ANALYTICS === '1';
const depthAccountId = '7c1f0d7e-2b4a-4c55-9a8e-3f1d2c6b5a40';
const reportFlags = { scheduledReportsEnabled: process.env.MOCK_REPORT_FLAGS !== 'noschedule',
    reportDeliveryEnabled: process.env.MOCK_REPORT_FLAGS !== 'nodelivery', reportExportsEnabled: true };
const reportRole = process.env.MOCK_REPORT_ROLE || 'owner';
const MUSIC_DRAFT_ID = '4ca1c8a9-d2fd-4590-a799-0801fbe288c1';
const MUSIC_ENTITLEMENTS = Object.freeze({
    available: true, mode: 'custom', output_count: 1, concurrency_limit: 4,
    balance: 240, free_credits: 0, free_expires_at: null,
    models: [{
        id: 'ace-step-1.5', name: 'Veyrnox Music', provider_contract: 'crun-suno-v1',
        generation_modes: ['simple', 'custom'],
        controls: {
            description: true, variety: ['Off', 'Normal', 'High', 'Extra', 'Max'], style_influence: true,
            exclude_styles: true, tempo_key_meter: false, duration_seconds: { min: 1, max: 135, default: 60, custom_only: true },
            lyrics: true, lyrics_required_for_custom_vocal: true, styles: true, title: true,
            vocal_gender: ['auto', 'male', 'female'], suno_model: ['v6', 'v6_mini', 'v6_wild'],
            weirdness: true, instrumental: 'optional',
        },
        limits: {
            prompt: 500, title: 80, lyrics: 5000, styles: 1000, exclude_styles: 1000,
            duration_seconds: { min: 1, max: 135, default: 60, custom_only: true },
            variety: { min: 0, max: 100, provider_min: 0, provider_max: 4 },
            style_weight: { min: 0, max: 1 }, weirdness: { min: 0, max: 1 },
        },
        counters: { prompt: { max: 500 }, title: { max: 80 }, lyrics: { max: 5000 }, styles: { max: 1000 }, exclude_styles: { max: 1000 } },
        credits_per_candidate: 18, total_credits: 18, instrumental_only: false, requires_paid_plan: false, available: true,
    }],
    custom_drafts: { available: true, autosave: true, generation_supported: true, lyrics_max: 5000, styles_max: 1000, title_max: 80, provider_contract: 'crun-suno-v1' },
    features: { albums: false, inspiration: false, studioChat: false, dailyChallenge: false, persistentQueue: false },
    daily_allowance: { enabled: false }, policy: { version: 'music-v1', pre_debit: true },
});
const MUSIC_SONGS = [
    { id: '66666666-6666-4666-8666-666666666661', title: 'Midnight Keys', job_id: '77777777-7777-4777-8777-777777777771', version_id: '55555555-5555-4555-8555-555555555551', lifecycle_status: 'active', revision: 1 },
    { id: '66666666-6666-4666-8666-666666666662', title: 'Neon Guitar', job_id: '77777777-7777-4777-8777-777777777772', version_id: '55555555-5555-4555-8555-555555555552', lifecycle_status: 'active', revision: 1 },
];
const MUSIC_SONG_DETAILS = new Map(MUSIC_SONGS.map((song) => {
    const version = {
        id: song.version_id, version_number: 1, operation: 'generate', parent_version_id: null,
        created_at: '2026-11-26T12:00:00.000Z', mime_type: 'audio/mpeg',
        capabilities: { playback: true, download: true, render: true, crop: true, stems: true, target_stem: true, extend: true, replace_section: true },
    };
    return [song.id, {
        ...song, audio_url: `/api/v1/jobs/${song.job_id}/asset`, current_version: version,
        versions: [{ ...version, is_current: true }], actions: ['stems', 'target_stems', 'extend', 'replace'],
        provenance: { source: 'development_fixture' },
    }];
}));
const state = {
    musicLibraryFixture: 'default',
    musicQuotes: new Map(),
    musicGenerations: new Map(),
    reports: ['manual', 'weekly', 'weekly'].map((cadence, i) => ({
        id: `ab000000-0000-4000-8000-00000000000${i + 1}`, brand_id: 'b1',
        name: ['Portfolio snapshot', 'Weekly summary', 'Legacy weekly summary'][i], account_id: null,
        range_days: 30, compare_previous: true, include_content: true, report_title: 'Studio report', accent_color: '#38bdf8',
        delivery_cadence: cadence, delivery_hour_utc: cadence === 'manual' ? null : 9,
        delivery_weekday: cadence === 'manual' ? null : 1, delivery_day: null,
        delivery_recipients: i === 1 ? ['reports@example.invalid'] : [], delivery_reply_to: '', delivery_message: '', delivery_format: 'pdf',
        next_delivery_at: null, last_delivery_at: null, last_delivery_status: null, last_delivery_error: null, updated_at: '2026-10-27T09:00:00Z',
    })),
    balance: 240, free: 10,
    threads: [{ id: randomUUID(), model_id: 'claude-sonnet', title: 'Launch plan for the spring drop', pinned: false, updated_at: new Date().toISOString() }],
    messages: new Map(),
    personas: [{ id: randomUUID(), name: 'Editor', instructions: 'Be concise. Tighten every sentence and keep the brand voice.', model_id: 'claude-sonnet', thinking: false, web: false }],
    folders: [{ id: randomUUID(), name: 'Launch' }],
    jobs: [
        { id: '77777777-7777-4777-8777-777777777771', model_id: 'ace-step-loop', credits: 12, created: Date.now() - 20_000, label: 'Midnight Keys', kind: 'text-to-audio' },
        { id: '77777777-7777-4777-8777-777777777772', model_id: 'ace-step-loop', credits: 12, created: Date.now() - 20_000, label: 'Neon Guitar', kind: 'text-to-audio' },
        { id: '99999999-9999-4999-8999-999999999991', model_id: 'nano-banana', credits: 5, created: Date.now() - 20_000, label: 'A glossy product portrait in soft studio light', kind: 'text-to-image' },
        { id: '99999999-9999-4999-8999-999999999992', model_id: 'kling-3', credits: 135, created: Date.now() - 20_000, label: 'A cinematic product reveal with a slow camera move', kind: 'text-to-video' },
    ],
    agentPlans: new Map(),
    socialPlan: process.env.MOCK_SOCIAL_PLAN === 'free' ? 'free' : 'publish',
    socialPosts: [
        { id: 'post-1', key: 'seed-1', status: 'scheduled', scheduled_at: new Date(Date.now() + 2 * 86_400_000).toISOString(), global_text: 'Spring launch teaser: the product turns in soft light.', created_at: '2026-10-18T10:00:00Z', updated_at: '2026-10-18T10:00:00Z', targets: [{ id: 't1', network: 'instagram', publish_status: 'pending', platform_post_url: null, last_error: null }] },
        { id: 'post-2', key: 'seed-2', status: 'failed', scheduled_at: '2026-10-17T09:00:00Z', global_text: 'Behind the scenes cut.', created_at: '2026-10-17T08:00:00Z', updated_at: '2026-10-17T09:05:00Z', targets: [{ id: 't2', network: 'tiktok', publish_status: 'failed', platform_post_url: null, last_error: 'The account access token expired. <b>Reconnect</b> the account.' }, { id: 't3', network: 'instagram', publish_status: 'published', platform_post_url: 'https://www.instagram.com/p/mock/', last_error: null }] },
    ],
    deleted: new Set(),
    comments: [
        { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', body: 'The ending gave me chills. Watched it twice.', created_at: '2026-10-18T09:00:00.000Z', username: 'sam_1', display_name: 'Sam' },
        { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', body: 'Buy cheap followers at example dot com!!!', created_at: '2026-10-18T10:00:00.000Z', username: 'spam_bot', display_name: 'Totally Real Fan' },
        { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', body: 'Great pacing for a short. More like this please.', created_at: '2026-10-18T11:00:00.000Z', username: 'lee_2', display_name: 'Lee' },
    ],
    ownComments: [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', body: 'Lovely cinematography.', status: 'approved', created_at: '2026-10-17T09:00:00.000Z' }],
    commentKeys: new Map(),
    blocks: new Map([['spam_account', { username: 'spam_account', display_name: 'Spam Account', created_at: '2026-10-17T09:00:00.000Z' }]]),
    connectStates: new Map(),
    referral: { code: 'K7M2PQ9XWD', referred: 2, attached: false },
    // The Vibe Check (server ADR-0251): none | skipped | completed, with the answers the app sent.
    vibe: { status: 'none', answers: {} },
    brandKits: new Map(),
    retention: new Map(),
    progress: new Map([['11111111-1111-4111-8111-111111111111', 24]]),
    musicRemixGenerations: new Map(),
    musicRemixQuotes: new Map(),
    musicRemixConfirmations: new Map(),
    musicDraft: { id: MUSIC_DRAFT_ID, updated_at: new Date().toISOString(), revision: 0,
        provider_contract: 'crun-suno-v1', model_id: 'ace-step-1.5', lyrics: '', styles: '', title: '' },
};
state.messages.set(state.threads[0].id, [
    { id: randomUUID(), role: 'user', content: 'Give me three angles for a spring launch video.' },
    { id: randomUUID(), role: 'assistant', content: '1. A 10-second reveal with the product turning in soft light.\n2. A before/after split screen.\n3. A fast montage of customers unboxing it.', credits: 1 },
]);

const FILM_ID = '11111111-1111-4111-8111-111111111111';
const CINEMA = Array.from({ length: 30 }, (_, i) => {
    const series = i % 5 === 4;
    const id = i === 0 ? FILM_ID : randomUUID();
    return {
        id, content_type: series ? 'SERIES' : i % 2 ? 'SHORT' : 'FILM', title: `${series ? 'The Long Night' : 'Short drama'} ${i + 1}`,
        synopsis: 'A twist at every turn. Nothing is what it seems when the lights go out.', language: 'en', ai_disclosures: [], categories: [],
        published_at: new Date(Date.now() - i * 3600e3).toISOString(), username: 'studio', display_name: 'Mock Studio',
        episode_count: series ? 3 : 0, duration_seconds: series ? null : 94,
    };
});
const episodes = (id) => [1, 2, 3].map((n) => ({ id: randomUUID(), position: n, title: `Episode ${n}`, synopsis: '', duration_seconds: 60, access: n < 3 ? 'free' : 'locked', credits: n < 3 ? 0 : 5 }));
// MOCK_PLAY_TTL shortens the token lifetime so renewal can be watched (the app renews 3 minutes early; use 200+).
const PLAY_TTL = Number(process.env.MOCK_PLAY_TTL || 900);
const plays = new Map();

// Keep the development dashboard faithful to the real accounts response so capability and role gates can be previewed.
// Keep the active demo accounts usable as the calendar advances. TikTok exercises expiry.
const demoExpiry = new Date(Date.now() + 14 * 86_400_000).toISOString();
const publishDashboardFlags = (role) => ({
    brandRole: role,
    plansEnabled: true,
    inboxEnabled: true,
    inboxWorkflowsEnabled: true,
    smartlinksEnabled: true,
    contentPresetsEnabled: true,
    queuesEnabled: true,
    approvalsEnabled: true,
    teamsEnabled: true,
    variantsEnabled: true,
    reportsEnabled: true,
    customerApiEnabled: true,
    customerWebhooksEnabled: true,
    adsEnabled: true,
    commerceEnabled: true,
    rssAutolistsEnabled: true,
});

// A real 8 second video for the quick-edit length probe, made once with ffmpeg when it is installed.
const CLIP_LENGTH_S = 8;
let clipFile = null;
function ensureClip() {
    if (clipFile) return clipFile;
    const out = join(tmpdir(), 'veyrnox-mock-clip.mp4');
    if (!existsSync(out)) {
        const r = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `testsrc=size=320x568:rate=24:duration=${CLIP_LENGTH_S}`, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: 'ignore' });
        if (r.status !== 0) return null;
    }
    clipFile = out;
    return out;
}

function jobAsset(job, origin) {
    const asset = qaAsset(job, origin, true);
    if (asset.mime_type === 'image/png') asset.size_bytes = PNG.length;
    if (asset.mime_type === 'video/mp4') {
        const file = ensureClip();
        if (file) asset.size_bytes = statSync(file).size;
    }
    return asset;
}

const CATALOG = [
    { id: 'video-agent', name: 'Video Agent', modality: 'brief-to-video', credits: 841, gated: false, durations: [], capabilities: { inputs: { brief: { type: 'string' } }, media: {} } },
    { id: 'nano-banana', name: 'Nano Banana', modality: 'text-to-image', credits: 5, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: {} } },
    { id: 'seedream-4', name: 'Seedream 4', modality: 'text-to-image', credits: 5, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: {} } },
    { id: 'veo-fast', name: 'Veo 3.1 Fast', modality: 'text-to-video', credits: 45, gated: false, durations: [5, 10], capabilities: { inputs: { prompt: { type: 'string' } }, media: {} } },
    { id: 'kling-3', name: 'Kling 3', modality: 'text-to-video', credits: 135, gated: false, durations: [5, 10], capabilities: { inputs: { prompt: { type: 'string' } }, media: {} } },
    { id: 'sfx-v2', name: 'ElevenLabs Sound Effects', modality: 'text-to-audio', credits: 2, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: {} } },
    { id: 'nano-banana-pro-edit-grsai', name: 'Veyrnox Image Edit', modality: 'image-to-image', credits: 9, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: { image: { required: true, label: 'Image' } } } },
    { id: 'kling-avatar-v2', name: 'Veyrnox Avatar', modality: 'image-to-video', credits: 98, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: { image: { required: true, label: 'Image' }, audio: { required: true, label: 'Audio', maxSeconds: 10 } } } },
    { id: 'latentsync', name: 'Veyrnox Lip Sync', modality: 'video-to-video', credits: 12, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: { video: { required: true, label: 'Video', maxSeconds: 40 }, audio: { required: true, label: 'Audio', maxSeconds: 40 } } } },
    { id: 'inworld-tts', name: 'Veyrnox Speech', modality: 'text-to-speech', credits: 2, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: {} } },
    { id: 'zonos2-voice-clone', name: 'Veyrnox Voice Clone', modality: 'text-to-speech', credits: 2, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: { audio: { required: true, label: 'Audio' } } } },
    { id: 'kling-3.0-i2v-kie', name: 'Veyrnox Product Video', modality: 'image-to-video', credits: 26, gated: false, durations: [5], capabilities: { inputs: { prompt: { type: 'string' } }, media: { image: { required: true, label: 'Image' } } } },
];
const CHAT_MODELS = [
    { id: 'claude-sonnet', name: 'Claude Sonnet', maker: 'claude', maker_label: 'Claude', credits_per_reply: 2, gated: false, options: { thinking: { extra_credits: 1 }, web: { extra_credits: 1 }, images: { extra_credits: 1 } } },
    { id: 'gpt-luna', name: 'GPT Luna', maker: 'chatgpt', maker_label: 'ChatGPT', credits_per_reply: 1, gated: false, options: { thinking: null, web: { extra_credits: 1 }, images: null } },
    { id: 'gemini-flash', name: 'Gemini Flash', maker: 'gemini', maker_label: 'Gemini', credits_per_reply: 1, gated: false, options: { thinking: { extra_credits: 1 }, web: null, images: { extra_credits: 1 } } },
];

// A 256x256 gradient PNG, so image results have something to show.
function png() {
    const w = 256, h = 256, raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
        raw[y * (w * 3 + 1)] = 0;
        for (let x = 0; x < w; x++) {
            const o = y * (w * 3 + 1) + 1 + x * 3;
            raw[o] = 62 + (x >> 2); raw[o + 1] = 230 - (y >> 2); raw[o + 2] = 196 - (x >> 3);
        }
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png();

// A JWT-shaped token (unsigned) with a subject, so the app has an account id for the AI-sharing consent record.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const mockJwt = () => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '00000000-0000-4000-8000-000000000001', exp: Math.floor(Date.now() / 1000) + 3600 })}.mock`;
const tokens = () => ({ access_token: mockJwt(), refresh_token: 'mock-refresh', expires_in: 3600, token_type: 'bearer' });
const jobState = (j) => { const age = Date.now() - j.created; return age < 2500 ? 'queued' : age < 6000 ? 'running' : 'succeeded'; };
const jobView = (j) => ({
    job_id: j.id, state: jobState(j), credits: j.credits, model_id: j.model_id,
    created_at: new Date(j.created).toISOString(), label: j.label, has_asset: jobState(j) === 'succeeded',
    output_kind: qaAssetKind(j),
});

const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); });
const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
    let m;
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname;
    if (mockQaJobs(req, res, url, state.jobs, jobState, CATALOG)) return;
    if (await mockSocialUploads(req, res, `http://${req.headers.host || `localhost:${PORT}`}`, state.socialPosts)) return;
    const body = req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT' || req.method === 'DELETE' ? await readBody(req) : {};
    console.log(req.method, path);
    if (mockMusicRemix(req, res, url, body, state)) return;
    if (mockMusicVideo(req, res, url, body, send)) return;
    if (mockSecurity(req, res, url, body)) return;

    if (path.startsWith('/mock-upload/') && req.method === 'PUT') {
        res.writeHead(200, { etag: '"mock-upload"' });
        return res.end();
    }

    if (path === '/__mock/music-library' && ['GET', 'POST'].includes(req.method)) {
        const fixture = url.searchParams.get('fixture') || body.fixture || 'default';
        if (!['default', 'empty'].includes(fixture)) return send(res, 400, { error: 'invalid_fixture' });
        state.musicLibraryFixture = fixture;
        return send(res, 200, { fixture });
    }

    if (path.startsWith('/auth/v1/token') || path === '/auth/v1/signup') return send(res, 200, tokens());
    if (path === '/auth/v1/logout') { res.writeHead(204); return res.end(); }
    if (path === '/auth/v1/settings' && req.method === 'GET') return send(res, 200, { passkeys_enabled: false });
    if (path === '/auth/v1/user' && req.method === 'GET') return send(res, 200, {
        id: '00000000-0000-4000-8000-000000000001',
        email: 'creator@veyrnox.local',
        app_metadata: { provider: 'email' },
        factors: [],
    });
    if (path === '/auth/v1/user' && req.method === 'PUT') return send(res, 200, { user: { email: 'creator@veyrnox.local' } });
    if (path === '/auth/v1/reauthenticate' && req.method === 'GET') return send(res, 200, { ok: true });
    if (path === '/auth/v1/passkeys' && req.method === 'GET') return send(res, 200, { passkeys: [] });
    if (path === '/auth/v1/user/oauth/grants' && req.method === 'GET') return send(res, 200, { grants: [] });
    if (path === '/auth/v1/user/oauth/grants' && req.method === 'DELETE') return send(res, 200, { revoked: true });
    if (path === '/clip.mp4') {
        const file = ensureClip();
        if (!file) { res.writeHead(404); return res.end(); }
        const buf = readFileSync(file);
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
        if (range) {
            const from = range[1] ? Number(range[1]) : 0;
            const to = range[2] ? Math.min(Number(range[2]), buf.length - 1) : buf.length - 1;
            res.writeHead(206, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${buf.length}`, 'content-length': to - from + 1 });
            return res.end(buf.subarray(from, to + 1));
        }
        res.writeHead(200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': buf.length });
        return res.end(buf);
    }
    if (path === '/asset.png') { res.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length }); return res.end(PNG); }
    if (path === '/api/v1/music/songs' && req.method === 'GET') return send(res, 200, { songs: state.musicLibraryFixture === 'empty' ? [] : [...MUSIC_SONGS, ...mockMusicRemixSongs] });
    if ((m = path.match(/^\/api\/v1\/music\/songs\/([0-9a-f-]+)$/i)) && req.method === 'GET') {
        const song = MUSIC_SONG_DETAILS.get(m[1].toLowerCase());
        return song ? send(res, 200, song) : send(res, 404, { error: 'not_found' });
    }
    if (path === '/api/v1/music/generation-quotes' && req.method === 'POST') {
        if (Object.keys(body).length === 1 && body.model_id === 'ace-step-loop') return send(res, 400, { error: 'prompt_required' });
        // One create is one track at one catalog unit (ADR-0379).
        const model = MUSIC_ENTITLEMENTS.models[0], credits = model.credits_per_candidate, quote_id = randomUUID();
        state.musicQuotes.set(quote_id, { credits, prompt: String(body.prompt || ''), title: String(body.title || '') || null });
        return send(res, 201, { quote_id, mode: body.mode === 'custom' ? 'custom' : 'simple', model_id: model.id,
            provider_contract: model.provider_contract, output_count: 1, credits_per_candidate: credits, total_credits: credits,
            balance: state.balance, balance_after: state.balance - credits, affordable: state.balance >= credits,
            expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), policy_version: MUSIC_ENTITLEMENTS.policy.version });
    }
    // The finished track plays the library fixture's audio, so its job and asset path must match that song.
    if (path === '/api/v1/music/generations' && req.method === 'POST') {
        const key = String(body.idempotency_key || '');
        const replay = [...state.musicGenerations.entries()].find(([, g]) => g.key === key);
        const quote = state.musicQuotes.get(body.quote_id);
        if (!replay && !quote) return send(res, 404, { error: 'not_found' });
        if (!replay && state.balance < quote.credits) return send(res, 402, { error: 'insufficient_balance' });
        const [generation_id, made] = replay ?? [randomUUID(), { ...quote, key, created_at: new Date().toISOString() }];
        if (!replay) {
            state.balance -= quote.credits;
            state.musicQuotes.delete(body.quote_id);
            state.musicGenerations.set(generation_id, made);
        }
        return send(res, replay ? 200 : 202, { generation_id, state: 'queued', balance_after: state.balance,
            candidates: [{ ordinal: 1, label: 'Track', job_id: MUSIC_SONGS[0].job_id, state: 'queued' }], ...(replay ? { idempotent: true } : {}) });
    }
    if ((m = path.match(/^\/api\/v1\/music\/generations\/([0-9a-f-]+)$/i)) && req.method === 'GET') {
        const made = state.musicGenerations.get(m[1]), song = MUSIC_SONGS[0];
        if (!made) return send(res, 404, { error: 'not_found' });
        return send(res, 200, { id: m[1], state: 'succeeded', model_id: MUSIC_ENTITLEMENTS.models[0].id, prompt: made.prompt,
            title: made.title, total_credits: made.credits, created_at: made.created_at,
            candidates: [{ ordinal: 1, label: 'Track', state: 'ready', job_id: song.job_id, song_id: song.id,
                version_id: song.version_id, error_code: null, credits: made.credits, audio_url: `/api/v1/jobs/${song.job_id}/asset` }] });
    }
    if (path === '/api/cinema/titles') {
        const limit = Number(url.searchParams.get('limit') || 24), beforeId = url.searchParams.get('before_id');
        const start = beforeId ? CINEMA.findIndex((t) => t.id === beforeId) + 1 : 0;
        const titles = CINEMA.slice(start, start + limit), last = titles[titles.length - 1];
        const more = start + limit < CINEMA.length;
        return send(res, 200, { titles, categories: [], next: more ? last.published_at : null, next_id: more ? last.id : null });
    }
    if ((m = path.match(/^\/api\/cinema\/posters\/([^/]+)$/))) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
    if (path === '/api/catalog') return send(res, 200, { models: CATALOG });
    // Publish brands (ADR-0135): the person's own, a client brand they edit, and one they can only view.
    const m0 = path.match(/^\/mock-provider\/(youtube|linkedin|twitter|tiktok)$/);
    const BRAND_CLIENT = '22222222-2222-4222-8222-222222222222';
    const BRAND_VIEW = '33333333-3333-4333-8333-333333333333';
    const brandHeader = String(req.headers['x-publish-brand-id'] || '');
    if (path === '/api/v1/social/brands' && req.method === 'GET') {
        return send(res, 200, { brands: [
            { id: '11111111-1111-4111-8111-111111111111', label: 'Veyrnox Studio', timezone: 'Europe/London', role: 'owner', paid: true },
            { id: BRAND_CLIENT, label: 'Acme Client', timezone: 'America/New_York', role: 'editor', paid: true },
            { id: BRAND_VIEW, label: 'Agency (view only)', timezone: 'UTC', role: 'viewer', paid: false },
        ] });
    }
    // Approvals: each reviewer carries a signed link, as the real route adds; the app must not show it.
    if (path === '/api/v1/social/approvals' && req.method === 'GET') {
        if (brandHeader === BRAND_VIEW) return send(res, 403, { error: 'brand_role_forbidden', role: 'viewer' });
        const link = 'https://mock.example/social/review/MOCK-SIGNED-LINK';
        return send(res, 200, { brand_id: brandHeader || 'b1', requests: brandHeader === BRAND_CLIENT ? [] : [
            { id: 'ap-1', post_id: 'p-1', policy: 'any', status: 'pending', scheduled_at: '2026-10-22T09:00:00Z', global_text: 'Spring drop is live: three new looks, free shipping this week.', created_at: '2026-10-18T10:00:00Z', reviewers: [
                { id: 'rv-1', email: 'sam@acme.example', decision: 'pending', comment: null, decided_at: null, url: link },
                { id: 'rv-2', email: 'lee@acme.example', decision: 'commented', comment: 'Can we soften the second line?', decided_at: '2026-10-18T12:30:00Z', url: link } ] },
            { id: 'ap-2', post_id: 'p-2', policy: 'any', status: 'approved', scheduled_at: null, global_text: 'Behind the scenes at the studio.', created_at: '2026-10-15T10:00:00Z', reviewers: [
                { id: 'rv-3', email: 'sam@acme.example', decision: 'approved', comment: 'Great.', decided_at: '2026-10-15T11:00:00Z', url: link } ] },
            { id: 'ap-3', post_id: 'p-3', policy: 'any', status: 'rejected', scheduled_at: null, global_text: 'Flash sale, 50% off everything.', created_at: '2026-10-12T10:00:00Z', reviewers: [
                { id: 'rv-4', email: 'lee@acme.example', decision: 'rejected', comment: 'Not approved by legal.', decided_at: '2026-10-12T15:00:00Z', url: link } ] },
        ] });
    }
    // Publish queues and disconnect (ADR-0161). The accounts the mock lists are fixed, so a disconnect is remembered here.
    const MOCK_QUEUE = { id: 'q-1', name: 'Weekday mornings', timezone: 'Europe/London', account_ids: ['acc-1'], enabled: true, slots: [{ weekday: 1, minute: 540 }, { weekday: 3, minute: 540 }, { weekday: 5, minute: 540 }] };
    if (path === '/api/v1/social/queues' && req.method === 'GET') return send(res, 200, { queues: [MOCK_QUEUE] });
    if (path === '/api/v1/social/queues/reserve' && req.method === 'POST') {
        if (body.queueId !== MOCK_QUEUE.id) return send(res, 404, { error: 'queue_not_found' });
        const at = new Date(Date.now() + 86_400_000); at.setUTCHours(9, 0, 0, 0);
        return send(res, 200, { assignment_id: randomUUID(), scheduled_at: at.toISOString(), account_ids: MOCK_QUEUE.account_ids });
    }
    if (path === '/api/v1/social/queues/reserve' && req.method === 'PATCH') return send(res, 200, { ok: true });
    const disc = path.match(/^\/api\/v1\/social\/accounts\/(acc-[a-z0-9]+)$/);
    if (disc && req.method === 'DELETE') { (state.goneAccounts ??= new Set()).add(disc[1]); return send(res, 200, { ok: true }); }
    if (path === '/api/v1/social/accounts' && brandHeader === BRAND_CLIENT) {
        return send(res, 200, { brand_id: BRAND_CLIENT, accountLimit: 5, planTier: 'publish', ...publishDashboardFlags('editor'), ...(uploadsEnabled ? { uploadsEnabled: true } : {}), accounts: [
            { id: 'acc-c1', network: 'linkedin', display_name: 'Acme Corp Page', avatar_url: null, status: 'active', connected_at: '2026-10-02T10:00:00Z', token_expires_at: demoExpiry, publishingEnabled: true, supportedMedia: ['image'] } ] });
    }
    if (path === '/api/v1/social/accounts' && brandHeader === BRAND_VIEW) return send(res, 200, { brand_id: BRAND_VIEW, accountLimit: 5, planTier: 'publish', ...publishDashboardFlags('viewer'), ...(uploadsEnabled ? { uploadsEnabled: true } : {}), accounts: [] });
    if (path === '/api/v1/social/accounts') return send(res, 200, { brand_id: 'b1', accountLimit: 5, planTier: 'publish', ...publishDashboardFlags('owner'), ...(uploadsEnabled ? { uploadsEnabled: true } : {}), accounts: ([
        { id: 'acc-1', network: 'instagram', display_name: 'Veyrnox Studio', avatar_url: null, status: 'active', connected_at: '2026-10-01T10:00:00Z', token_expires_at: demoExpiry, publishingEnabled: true, supportedMedia: ['image', 'video'] },
        { id: 'acc-2', network: 'tiktok', display_name: 'veyrnox.ai', avatar_url: null, status: 'expired', connected_at: '2026-09-01T10:00:00Z', token_expires_at: '2026-10-01T10:00:00Z', publishingEnabled: true, supportedMedia: ['image', 'video'] },
        ...(analyticsDepth ? [{ id: depthAccountId, network: 'twitter', display_name: null, external_account_id: 'veyrnox_x', avatar_url: null,
            status: 'active', connected_at: '2026-10-01T10:00:00Z', token_expires_at: null, publishingEnabled: true, supportedMedia: ['image', 'video'] }] : [])
    ]).filter((a) => !state.goneAccounts?.has(a.id)) });
    // Publish posts (stateful): create, reschedule, cancel and restore, with the version stamp the real routes require.
    if (path === '/api/v1/social/posts' && req.method === 'POST') {
        if (validateUploadMedia(req, res, body)) return;
        const at = body.publishNow === true ? new Date().toISOString() : body.scheduledAt;
        if (!at || Number.isNaN(Date.parse(at))) return send(res, 400, { error: 'invalid_schedule' });
        if (body.publishNow !== true && body.scheduledAt && state.socialPlan !== 'publish') return send(res, 402, { error: 'publish_plan_required', feature: 'scheduling' });
        if (!Array.isArray(body.accountIds) || body.accountIds.length === 0) return send(res, 400, { error: 'invalid_account_ids' });
        if (typeof body.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(body.idempotencyKey)) return send(res, 400, { error: 'invalid_idempotency_key' });
        const prior = state.socialPosts.find((x) => x.key === body.idempotencyKey);
        if (prior) return send(res, 201, { post_id: prior.id, idempotent: true, target_count: prior.targets.length });
        const id = randomUUID();
        const now = new Date().toISOString();
        state.socialPosts.unshift({ id, key: body.idempotencyKey, media: body.media, status: body.publishNow === true ? 'published' : 'scheduled', scheduled_at: at, global_text: body.globalText || '', created_at: now, updated_at: now,
            targets: body.accountIds.map((a, i) => ({ id: randomUUID(), network: a === 'acc-2' ? 'tiktok' : 'instagram', publish_status: body.publishNow === true ? 'published' : 'pending', platform_post_url: null, last_error: null })) });
        console.log('MOCK created post', id, body.publishNow === true ? 'now' : 'scheduled');
        return send(res, 201, { post_id: id, idempotent: false, target_count: body.accountIds.length });
    }
    // SmartLink (ADR-0171): one saved page, kept in memory.
    if (path === '/api/v1/social/smartlink' && req.method === 'GET') return send(res, 200, state.smartlink ?? { brand_id: 'b1', smartlink: null, items: [], totals: { views: 0, clicks: 0 } });
    if (path === '/api/v1/social/smartlink' && req.method === 'PUT') {
        if (body.slug === 'taken') return send(res, 409, { error: 'slug_taken' });
        state.smartlink = { brand_id: 'b1', smartlink: { id: 'sl-1', slug: body.slug, title: body.title, bio: body.bio, avatar_url: body.avatarUrl || null, theme: body.theme, published: body.published }, items: body.items.map((i, n) => ({ id: i.id || `it-${n}`, label: i.label, url: i.url, enabled: i.enabled, clicks: 3 * n })), totals: { views: 42, clicks: 9 } };
        return send(res, 200, { smartlink_id: 'sl-1' });
    }
    // Drafts approve and discard (ADR-0162): the batch leaves the list; a free plan is refused for approve like the real route.
    if (path === '/api/v1/social/drafts' && req.method === 'POST') {
        if (body.action === 'approve' && state.socialPlan !== 'publish') return send(res, 402, { error: 'publish_plan_required', feature: 'scheduling' });
        if (!['approve', 'discard'].includes(body.action) || typeof body.batchId !== 'string') return send(res, 400, { error: 'invalid_action' });
        state.draftsGone = [...(state.draftsGone ?? []), ...(body.postId ? [body.postId] : ['dr-1', 'dr-2'])];
        return send(res, 200, body.action === 'approve' ? { approved: 2, failed: 0 } : { discarded: body.postId ? 1 : 2 });
    }
    // Locked states (ADR-0162): start the mock with state.socialPlan 'free' to see the Unlock card.
    if ((path === '/api/v1/social/calendar' || path === '/api/v1/social/analytics') && state.socialPlan !== 'publish') return send(res, 402, { error: 'publish_plan_required', feature: path.endsWith('calendar') ? 'calendar' : 'analytics' });
    // Contacts (ADR-0165): two people; a save is kept in memory.
    if (path === '/api/v1/social/contacts' && req.method === 'GET') {
        state.contacts ??= [{ account_id: 'acc-1', network: 'instagram', account_name: 'Veyrnox Studio', external_id: 'ig-100', name: 'Lee Park', avatar_url: null, last_active_at: '2026-10-19T09:00:00Z', message_count: 6, unread_count: 2, tags: ['vip'], subscription_status: 'subscribed', notes: 'Asked about prints.' }, { account_id: 'acc-1', network: 'instagram', account_name: 'Veyrnox Studio', external_id: 'ig-200', name: 'Sam Rivera', avatar_url: null, last_active_at: '2026-10-17T09:00:00Z', message_count: 2, unread_count: 0, tags: [], subscription_status: 'unknown', notes: null }];
        const q = (url.searchParams.get('search') || '').toLowerCase(); const st = url.searchParams.get('subscriptionStatus');
        return send(res, 200, { brandRole: 'owner', contacts: state.contacts.filter((c) => c.name.toLowerCase().includes(q) && (!st || c.subscription_status === st)) });
    }
    if (path === '/api/v1/social/contacts' && req.method === 'PATCH') {
        const c = (state.contacts ?? []).find((x) => x.external_id === body.externalId);
        if (!c) return send(res, 404, { error: 'contact_not_found' });
        Object.assign(c, { tags: body.tags, subscription_status: body.subscriptionStatus, notes: body.notes || null });
        return send(res, 200, { ok: true, tags: c.tags, subscriptionStatus: c.subscription_status });
    }
    // Team, activity, queues and autolists (ADR-0163). Read-mostly; saves answer ok without keeping state.
    if (path === '/api/v1/social/team' && req.method === 'GET') return send(res, 200, { brand_id: 'b1', brand_name: 'Veyrnox Studio', actor_role: 'owner', members: [{ user_id: 'u-1', email: 'you@example.test', role: 'owner', joined_at: '2026-09-01T00:00:00Z' }, { user_id: 'u-2', email: 'lee@acme.example', role: 'editor', joined_at: '2026-10-05T00:00:00Z' }], invitations: [{ id: 'inv-1', email: 'sam@acme.example', role: 'reviewer', status: 'pending', expires_at: '2026-10-30T00:00:00Z', created_at: '2026-10-16T00:00:00Z' }] });
    if (path === '/api/v1/social/activity' && req.method === 'GET') {
        const first = !url.searchParams.get('cursor');
        const mk = (n, action) => ({ id: `ev-${n}`, source: 'publish', action, target_id: null, actor_email: n % 2 ? 'you@example.test' : null, detail: n === 1 ? { network: 'instagram' } : null, created_at: new Date(Date.now() - n * 3_600_000).toISOString() });
        return send(res, 200, first ? { actor_role: 'owner', events: [mk(1, 'account_connected'), mk(2, 'post_scheduled'), mk(3, 'invite_member')], next_cursor: { created_at: mk(3).created_at, id: 'ev-3', source: 'publish' } } : { actor_role: 'owner', events: [mk(4, 'draft_approved'), mk(5, 'account_disconnected')], next_cursor: null });
    }
    if (path === '/api/v1/social/queues' && req.method === 'PUT') return send(res, 200, { queue_id: body.id || randomUUID() });
    if (path === '/api/v1/social/queues' && req.method === 'DELETE') return send(res, 200, { ok: true });
    if (path === '/api/v1/social/autolists' && req.method === 'GET') return send(res, 200, { brandRole: 'owner', autolists: [{ id: 'al-1', queue_id: 'q-1', queue_name: 'Weekday mornings', name: 'Studio blog', feed_url: 'https://example.test/feed.xml', caption_template: '{{title}} {{link}}', refresh_interval_minutes: 360, enabled: true, auto_schedule: false, last_refreshed_at: '2026-10-19T06:00:00Z', last_error: null, items: [{ id: 'it-1', title: 'Softer product light', status: 'new' }] }] });
    if (path === '/api/v1/social/autolists' && (req.method === 'PUT' || req.method === 'DELETE')) return send(res, 200, req.method === 'PUT' ? { autolist_id: body.id || randomUUID() } : { ok: true });
    // Drafts (ADR-0139): two in one batch and one alone; read-only here.
    if (path === '/api/v1/social/drafts' && req.method === 'GET') {
        const B = '44444444-4444-4444-8444-444444444444';
        return send(res, 200, { brand_id: 'b1', approvalEnabled: true, drafts: ([
            { id: 'dr-1', draft_batch_id: B, scheduled_at: '2026-10-23T09:00:00Z', global_text: 'Monday motivation: the studio is open and the kettle is on.', created_at: '2026-10-18T09:00:00Z', media: [{ media_type: 'image', job_id: 'j1' }], networks: ['instagram', 'linkedin'] },
            { id: 'dr-2', draft_batch_id: B, scheduled_at: '2026-10-24T12:00:00Z', global_text: 'Three tips for softer product light.', created_at: '2026-10-18T09:00:01Z', media: [], networks: ['linkedin'] },
            { id: 'dr-3', draft_batch_id: null, scheduled_at: null, global_text: 'Draft with no batch or time yet.', created_at: '2026-10-17T09:00:00Z', media: [{ media_type: 'video', job_id: 'j2' }], networks: [] },
        ]).filter((d) => !state.draftsGone?.includes(d.id)) });
    }
    // Calendar (ADR-0138): posts whose time falls in [from, to), oldest first, with the action flags the real route adds.
    if (path === '/api/v1/social/calendar' && req.method === 'GET') {
        const from = Date.parse(url.searchParams.get('from') || '');
        const to = Date.parse(url.searchParams.get('to') || '');
        if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 43 * 86400000) return send(res, 400, { error: 'invalid_range' });
        const status = url.searchParams.get('status');
        const network = url.searchParams.get('network');
        const inRange = state.socialPosts.filter((p) => p.scheduled_at && Date.parse(p.scheduled_at) >= from && Date.parse(p.scheduled_at) < to)
            .filter((p) => (!status || p.status === status) && (!network || p.targets?.some((target) => target.network === network)))
            .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at))
            .map(({ key, ...p }) => ({ ...p, can_reschedule: p.status === 'scheduled', can_cancel: p.status === 'scheduled', can_restore: p.status === 'canceled' }));
        return send(res, 200, { posts: inRange, next: null });
    }
    // Best time (ADR-0138): a made-up but consistent twelve weeks for any account; ?accountId=none-yet answers "not computed yet".
    if (path === '/api/v1/social/best-time' && req.method === 'GET') {
        if (url.searchParams.get('accountId') === 'none-yet') return send(res, 200, { insights: null });
        const heatmap = [];
        for (let d = 1; d <= 7; d++) for (const h of [9, 12, 18]) heatmap.push({ day: d, hour: h, posts: 1 + ((d + h) % 5), score: ((d * h) % 7) * 6 });
        return send(res, 200, { insights: { timezone: 'Europe/London', period_start: '2026-07-27', period_end: '2026-10-19', recorded_posts: 40, measured_posts: 31, history_days: 84, computed_at: '2026-10-18T00:00:00Z',
            heatmap, frequency: [{ week: '2026-10-05', posts: 2, measured_posts: 2, avg_interactions: 14 }, { week: '2026-10-12', posts: 4, measured_posts: 3, avg_interactions: 21 }, { week: '2026-09-28', posts: 2, measured_posts: 2, avg_interactions: 18 }] } });
    }
    // Connect a network (ADR-0140): the server's mobile contract (ADR-0136), with a real PKCE check. youtube and twitter
    // connect; linkedin answers the account-limit refusal; tiktok's fake provider page says access_denied.
    if (m0 && req.method === 'GET') {
        const name = m0[1];
        const st = url.searchParams.get('state') || '';
        const target = name === 'tiktok'
            ? `ai.veyrnox.app://social/callback?network=${name}&error=access_denied`
            : `ai.veyrnox.app://social/callback?network=${name}&code=MOCKCODE&state=${encodeURIComponent(st)}`;
        res.writeHead(302, { location: target, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
        return res.end();
    }
    const mc = path.match(/^\/api\/v1\/social\/accounts\/(youtube|linkedin|twitter|tiktok)\/(connect|callback)$/);
    if (mc && req.method === 'POST') {
        if (body.client !== 'mobile') return send(res, 400, { error: 'invalid_body' });
        if (mc[2] === 'connect') {
            if (typeof body.codeChallenge !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(body.codeChallenge)) return send(res, 400, { error: 'invalid_code_challenge' });
            const stateId = `MOCK.${randomUUID()}`;
            state.connectStates.set(stateId, body.codeChallenge);
            return send(res, 200, { authorizeUrl: `http://localhost:${PORT}/mock-provider/${mc[1]}?state=${encodeURIComponent(stateId)}` });
        }
        const challenge = state.connectStates.get(body.state);
        if (!challenge) return send(res, 400, { error: 'invalid_state' });
        state.connectStates.delete(body.state);
        const verifier = String(body.codeVerifier || '');
        if (!/^[A-Za-z0-9_-]{43,128}$/.test(verifier) || createHash('sha256').update(verifier).digest('base64url') !== challenge) return send(res, 502, { error: 'connect_failed' });
        if (body.code !== 'MOCKCODE') return send(res, 502, { error: 'connect_failed' });
        if (mc[1] === 'linkedin') return send(res, 409, { ok: false, code: 'ACCOUNT_LIMIT', limit: 1 });
        return send(res, 200, { ok: true, account: { id: `acc-${mc[1]}`, network: mc[1], display_name: `Mock ${mc[1]} page`, avatar_url: null, status: 'active' } });
    }
    if (path === '/api/v1/social/posts' && req.method === 'GET') return send(res, 200, { brand_id: 'b1', posts: state.socialPosts.map(({ key, updated_at, ...p }) => p) });
    m = path.match(/^\/api\/v1\/social\/posts\/([^/]+)$/);
    if (m && req.method === 'GET') {
        const found = state.socialPosts.find((x) => x.id === m[1]);
        if (!found) return send(res, 404, { error: 'post_not_found' });
        const { key, ...row } = found;
        return send(res, 200, { brand_id: 'b1', brandRole: 'owner', post: row });
    }
    m = path.match(/^\/api\/v1\/social\/posts\/([^/]+)(\/schedule)?$/);
    if (m && req.method === 'PATCH') {
        const post = state.socialPosts.find((x) => x.id === m[1]);
        if (!post) return send(res, 404, { error: 'POST_NOT_FOUND' });
        const now = new Date().toISOString();
        if (m[2]) {
            if (post.status !== 'scheduled') return send(res, 409, { error: 'POST_STARTED' });
            if (body.expectedAt !== post.scheduled_at) return send(res, 409, { error: 'SCHEDULE_CHANGED' });
            post.scheduled_at = body.scheduledAt; post.updated_at = now;
            return send(res, 200, { scheduled_at: post.scheduled_at, idempotent: false });
        }
        if (body.expectedUpdatedAt !== post.updated_at) return send(res, 409, { error: 'POST_CHANGED' });
        if (body.action === 'cancel') { if (post.status !== 'scheduled') return send(res, 409, { error: 'POST_STARTED' }); post.status = 'canceled'; post.updated_at = now; return send(res, 200, { updated_at: now, idempotent: false }); }
        if (body.action === 'restore') { if (post.status !== 'canceled') return send(res, 409, { error: 'POST_CHANGED' }); post.status = 'scheduled'; post.scheduled_at = body.scheduledAt; post.updated_at = now; return send(res, 200, { updated_at: now, scheduled_at: post.scheduled_at, idempotent: false }); }
        return send(res, 400, { error: 'invalid_body' });
    }
    if (path === '/api/v1/social/reports') {
        const brand = brandHeader || 'b1';
        const rows = state.reports.filter(r => r.brand_id === brand);
        if (req.method === 'GET') return send(res, 200, { templates: rows, brandRole: reportRole, ...reportFlags });
        if (!['owner', 'manager', 'editor', 'analyst'].includes(reportRole)) return send(res, 403, { error: 'forbidden' });
        const id = req.method === 'DELETE' ? new URL(req.url, 'http://x').searchParams.get('id') : body.id;
        const existing = rows.find(r => r.id === id);
        if (req.method === 'DELETE') {
            if (!existing) return send(res, 404, { error: 'report_not_found' });
            state.reports = state.reports.filter(r => r !== existing);
            return send(res, 200, { ok: true });
        }
        if (req.method === 'PUT') {
            const cadence = body.deliveryCadence ?? 'manual';
            if (cadence !== 'manual' && !reportFlags.scheduledReportsEnabled) return send(res, 404, { error: 'scheduled_reports_not_open' });
            const recipients = Array.isArray(body.deliveryRecipients) ? [...new Set(body.deliveryRecipients.map(v => typeof v === 'string' ? v.trim().toLowerCase() : ''))] : [];
            const email = /^[^\s<>@]{1,64}@[^\s<>@]{1,185}\.[^\s<>@]{1,63}$/;
            const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            if (!name || name.length > 80 || (id != null && !uuid.test(id)) || (body.accountId && !uuid.test(body.accountId))
                || ![7, 30, 90, 365].includes(body.rangeDays) || typeof body.comparePrevious !== 'boolean' || typeof body.includeContent !== 'boolean'
                || !/^#[0-9a-f]{6}$/i.test(body.accentColor || '') || (body.reportTitle || '').trim().length > 100
                || !['manual', 'weekly', 'monthly'].includes(cadence) || (cadence !== 'manual' && !integer(body.deliveryHourUtc, 0, 23))
                || (cadence === 'weekly' && !integer(body.deliveryWeekday, 1, 7)) || (cadence === 'monthly' && !integer(body.deliveryDay, 1, 28))
                || (cadence !== 'manual' && !recipients.length) || recipients.length > 10 || recipients.some(v => v.length > 254 || !email.test(v))
                || (body.deliveryReplyTo && (body.deliveryReplyTo.length > 254 || !email.test(body.deliveryReplyTo.trim())))
                || (body.deliveryMessage || '').trim().length > 1000 || !['pdf', 'pptx'].includes(body.deliveryFormat ?? 'pdf')) return send(res, 400, { error: 'invalid_body' });
            if (id && !existing) return send(res, 404, { error: 'report_not_found' });
            if (rows.some(r => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) return send(res, 409, { error: 'report_name_taken' });
            if (!existing && rows.length >= 50) return send(res, 409, { error: 'report_limit' });
            const row = { id: id || randomUUID(), brand_id: brand, name, account_id: body.accountId || null, range_days: body.rangeDays,
                compare_previous: body.comparePrevious, include_content: body.includeContent, report_title: (body.reportTitle || '').trim(), accent_color: body.accentColor.toLowerCase(),
                delivery_cadence: cadence, delivery_hour_utc: cadence === 'manual' ? null : body.deliveryHourUtc,
                delivery_weekday: cadence === 'weekly' ? body.deliveryWeekday : null, delivery_day: cadence === 'monthly' ? body.deliveryDay : null,
                delivery_recipients: recipients, delivery_reply_to: (body.deliveryReplyTo || '').trim().toLowerCase(), delivery_message: (body.deliveryMessage || '').trim(),
                delivery_format: body.deliveryFormat || 'pdf', next_delivery_at: null, last_delivery_at: existing?.last_delivery_at ?? null,
                last_delivery_status: existing?.last_delivery_status ?? null, last_delivery_error: null, updated_at: new Date().toISOString() };
            if (existing) Object.assign(existing, row); else state.reports.push(row);
            return send(res, 200, { template_id: row.id });
        }
    }
    if (analyticsDepth && path === '/api/v1/social/analytics') {
        const id = new URL(req.url, 'http://x').searchParams.get('accountId');
        if (id !== 'acc-1' && id !== depthAccountId) return send(res, 404, { error: 'account_not_found' });
        const twitter = id === depthAccountId;
        return send(res, 200, { planTier: 'publish', analyticsDays: 365,
            account: { id, network: twitter ? 'twitter' : 'instagram', display_name: twitter ? null : 'Veyrnox Studio', status: 'active' },
            sync: { last_ok_at: '2026-10-18T06:00:00Z', failing: false },
            evolution: twitter ? [{ date: '2026-10-18', metrics: { followers: 300 } }] : [{ date: '2026-10-17', metrics: { followers: 1240, reach: 5300 } }, { date: '2026-10-18', metrics: { followers: 1262, reach: 6120, video_views: 880 } }],
            posts: twitter ? [{ id: 'ap-x1', published_at: '2026-10-17T09:00:00Z', type: 'post', permalink: 'https://x.com/veyrnox_x/status/1', caption: 'Studio news #Studio #Création', metrics: { likes: 24, comments: 3, impressions: 900 } }] :
                [{ id: 'ap-1', published_at: '2026-10-17T09:00:00Z', type: 'reel', permalink: 'https://www.instagram.com/p/mock/', caption: 'Behind the scenes cut. #Studio #Création', metrics: { likes: 140, comments: 12, reach: 610, views: 880 } }],
        });
    }
    if (path === '/api/v1/social/analytics') return send(res, 200, { account: { id: 'acc-1', network: 'instagram', display_name: 'Veyrnox Studio', status: 'active' }, sync: { last_ok_at: '2026-10-18T06:00:00Z', failing: false }, evolution: [{ date: '2026-10-17', metrics: { followers: 1240, reach: 5300 } }, { date: '2026-10-18', metrics: { followers: 1262, reach: 6120, video_views: 880 } }], posts: [{ id: 'ap-1', published_at: '2026-10-17T09:00:00Z', type: 'reel', permalink: 'https://www.instagram.com/p/mock/', caption: 'Behind the scenes cut.', metrics: { likes: 140, comments: 12 } }] });
    // Publish workflows: two saved ones you can edit, switch on or off, create and delete. State is kept while the mock runs.
    const WORKFLOWS = (globalThis.__MOCK_WORKFLOWS ??= [
        { id: '66666666-6666-4666-8666-666666666666', name: 'Shipping questions', kind: 'message', match_mode: 'contains', keyword: 'ship', reply_text: 'We ship worldwide, usually in 5 to 7 days.', enabled: true, suggestion_count: 12, updated_at: '2026-10-19T09:00:00Z', account_id: null },
        { id: '77777777-7777-4777-8777-777777777777', name: 'Welcome comments', kind: 'comment', match_mode: 'exact', keyword: 'hello', reply_text: 'Welcome aboard!', enabled: false, suggestion_count: 3, updated_at: '2026-10-18T09:00:00Z', account_id: null },
    ]);
    if (path === '/api/v1/social/workflows' && req.method === 'GET') return send(res, 200, { workflows: WORKFLOWS });
    if (path === '/api/v1/social/workflows' && req.method === 'PUT') {
        const row = { name: String(body.name || '').trim(), kind: body.kind ?? null, match_mode: body.matchMode, keyword: String(body.keyword || '').trim(), reply_text: String(body.replyText || '').trim(), enabled: body.enabled === true, account_id: body.accountId ?? null, updated_at: new Date().toISOString() };
        if (!row.name || !row.keyword || !row.reply_text) return send(res, 400, { error: 'invalid_workflow' });
        const i = WORKFLOWS.findIndex((w) => w.id === body.id);
        if (i >= 0) { Object.assign(WORKFLOWS[i], row); return send(res, 200, { id: body.id, created: false }); }
        const id = `88888888-8888-4888-8888-${String(Date.now()).slice(-12).padStart(12, '0')}`;
        WORKFLOWS.push({ id, suggestion_count: 0, ...row });
        return send(res, 201, { id, created: true });
    }
    if (path === '/api/v1/social/workflows' && req.method === 'DELETE') {
        const id = new URL(req.url, 'http://x').searchParams.get('id');
        const i = WORKFLOWS.findIndex((w) => w.id === id);
        if (i < 0) return send(res, 404, { error: 'not_found' });
        WORKFLOWS.splice(i, 1);
        return send(res, 200, { deleted: true });
    }
    if (mockInbox(req, res, path, body, send)) return;
    if (mockCommerce(req, res, path, body, send, brandHeader, BRAND_VIEW)) return;
    // Workspaces and projects (create, rename, delete and restore keep their state while the mock runs). The real routes answer errors as {error:{code,message}}, an object.
    const PROJECTS = (globalThis.__MOCK_PROJECTS ??= [
        { id: 'c1111111-1111-4111-8111-111111111111', workspace_id: 'a1111111-1111-4111-8111-111111111111', owner_id: 'u1', name: 'Spring launch reel', version: 54, created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-18T09:00:00Z' },
        { id: 'c2222222-2222-4222-8222-222222222222', workspace_id: 'a1111111-1111-4111-8111-111111111111', owner_id: 'u1', name: 'Product teaser', version: 3, created_at: '2026-10-10T10:00:00Z', updated_at: '2026-10-12T09:00:00Z' },
    ]);
    const PROJECT_DOCUMENTS = (globalThis.__MOCK_PROJECT_DOCUMENTS ??= new Map());
    const WORKSPACES = [
        { id: 'a1111111-1111-4111-8111-111111111111', organisation_id: 'o1', name: 'Studio', is_default: true },
        { id: 'a2222222-2222-4222-8222-222222222222', organisation_id: 'o1', name: 'Client work', is_default: false },
    ];
    if (path === '/api/v1/workspaces' && req.method === 'GET') return send(res, 200, { workspaces: WORKSPACES });
    m = path.match(/^\/api\/v1\/workspaces\/([^/]+)\/brand-kit$/);
    if (m) {
        if (!WORKSPACES.some((workspace) => workspace.id === m[1])) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'Workspace not found.' } });
        const saved = state.brandKits.get(m[1]) ?? { kit: null, version: 0 };
        if (req.method === 'GET') return send(res, 200, { ...saved, canEdit: true });
        if (req.method === 'PUT') {
            if (body.expected_version !== saved.version) return send(res, 409, { error: { code: 'REVISION_CONFLICT', message: 'The brand kit changed.' } });
            if (body.kit?.assets?.some(a => !['b5555555-5555-4555-8555-555555555555', 'b6666666-6666-4666-8666-666666666666'].includes(a?.assetId))) return send(res, 404, { error: { code: 'NOT_FOUND' } });
            const next = { kit: body.kit, version: saved.version + 1 };
            state.brandKits.set(m[1], next);
            return send(res, 200, { ...next, canEdit: true });
        }
    }
    m = path.match(/^\/api\/v1\/workspaces\/([^/]+)\/brand-assets$/);
    if (m && req.method === 'GET') return send(res, 200, { assets: [
        { id: 'b5555555-5555-4555-8555-555555555555', project_id: PROJECTS[0].id, sniffed_type: 'image/png', byte_size: PNG.length, width: 256, height: 256, duration_ms: null },
        { id: 'b6666666-6666-4666-8666-666666666666', project_id: PROJECTS[1].id, sniffed_type: 'video/mp4', byte_size: 40099, width: 320, height: 568, duration_ms: CLIP_LENGTH_S * 1000 },
    ], truncated: false });
    if (path === '/api/v1/projects' && req.method === 'GET') {
        const w = new URL(req.url, 'http://x').searchParams.get('workspace_id');
        return send(res, 200, { projects: PROJECTS.filter((p) => p.workspace_id === w) });
    }
    if (path === '/api/v1/projects' && req.method === 'POST') {
        if (typeof body.name !== 'string' || !body.name.trim()) return send(res, 400, { error: { code: 'INVALID_NAME', message: 'Project name must contain 1-120 characters.', requestId: 'mock' } });
        const made = { id: randomUUID(), workspace_id: body.workspace_id, owner_id: 'u1', name: body.name.trim(), version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        PROJECTS.push(made);
        return send(res, 201, { project: made, idempotent: false });
    }
    m = path.match(/^\/api\/v1\/projects\/([^/]+)\/document$/);
    if (m && req.method === 'GET') {
        const p = PROJECTS.find((x) => x.id === m[1]);
        if (!p) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'The resource was not found.', requestId: 'mock' } });
        const document = PROJECT_DOCUMENTS.get(p.id) ?? { schema_version: 3, project_id: p.id, brief: '', canvas: { aspect_ratio: '16:9', frame_rate: 30 } };
        PROJECT_DOCUMENTS.set(p.id, document);
        return send(res, 200, { revision: p.version, document });
    }
    if (m && req.method === 'PUT') {
        const p = PROJECTS.find((x) => x.id === m[1]);
        if (!p) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'The resource was not found.', requestId: 'mock' } });
        if (body.expected_revision !== p.version) return send(res, 409, { error: { code: 'REVISION_CONFLICT', message: 'The project changed.', requestId: 'mock' } });
        if (body.document) PROJECT_DOCUMENTS.set(p.id, body.document);
        p.version += 1; p.updated_at = new Date().toISOString();
        return send(res, 200, { revision: p.version, restored_from: body.restore_revision });
    }
    m = path.match(/^\/api\/v1\/projects\/([^/]+)\/assets$/);
    if (m && req.method === 'GET') {
        if (!PROJECTS.some((x) => x.id === m[1])) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'The resource was not found.', requestId: 'mock' } });
        return send(res, 200, { assets: [] });
    }
    m = path.match(/^\/api\/v1\/projects\/([^/]+)(\/history)?$/);
    if (m && !m[2] && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const i = PROJECTS.findIndex((x) => x.id === m[1]);
        if (i < 0) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'The resource was not found.', requestId: 'mock' } });
        if (body.version !== PROJECTS[i].version) return send(res, 409, { error: { code: 'VERSION_CONFLICT', message: 'The project changed.', requestId: 'mock' } });
        if (req.method === 'DELETE') { const [gone] = PROJECTS.splice(i, 1); return send(res, 200, { project: gone }); }
        PROJECTS[i].name = String(body.name).trim(); PROJECTS[i].version += 1; PROJECTS[i].updated_at = new Date().toISOString();
        return send(res, 200, { project: PROJECTS[i] });
    }
    if (m && req.method === 'GET') {
        const p = PROJECTS.find((x) => x.id === m[1]);
        if (!p) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'The resource was not found.', requestId: 'mock' } });
        if (!m[2]) return send(res, 200, { project: p });
        const before = Number(new URL(req.url, 'http://x').searchParams.get('before') || p.version + 1);
        const revs = []; for (let r = Math.min(before - 1, p.version); r >= 1 && revs.length < 50; r--) revs.push({ revision: r, actor_id: 'u1', created_at: new Date(Date.parse(p.updated_at) - (p.version - r) * 3600000).toISOString(), restored_from: r === 40 ? 12 : null });
        return send(res, 200, { versions: revs, next_before: revs.length === 50 ? revs[49].revision : null });
    }
    // Library files (read-only): film masters and editor renders, with the real routes' shapes. The asset link is http
    // here, which the app refuses on purpose, so Share and Save cannot be exercised against the mock.
    const FILES = {
        masters: [
            { id: 'a1111111-1111-4111-8111-111111111111', source_job_id: null, label: 'Spring launch master', sha256: 'a'.repeat(64), size_bytes: 41_943_040, width: 1920, height: 1080, seconds: 74, frame_rate: 30, created_at: new Date(Date.now() - 2 * 86400000).toISOString(), expires_at: new Date(Date.now() + 28 * 86400000).toISOString() },
            { id: 'a2222222-2222-4222-8222-222222222222', source_job_id: null, label: 'Teaser cut', sha256: 'b'.repeat(64), size_bytes: 9_437_184, width: 1080, height: 1920, seconds: 12.5, frame_rate: 30, created_at: new Date(Date.now() - 20 * 86400000).toISOString(), expires_at: new Date(Date.now() + 3 * 3600000).toISOString() },
            { id: 'a3333333-3333-4333-8333-333333333333', source_job_id: null, label: 'Old promo', sha256: 'c'.repeat(64), size_bytes: 20_971_520, width: 1280, height: 720, seconds: 30, frame_rate: 25, created_at: new Date(Date.now() - 40 * 86400000).toISOString(), expires_at: new Date(Date.now() - 86400000).toISOString() },
        ],
        renders: [
            { id: 'b1111111-1111-4111-8111-111111111111', label: 'Editor export: product reel', sha256: 'd'.repeat(64), size_bytes: 15_728_640, state: 'stored', width: 1080, height: 1920, seconds: 22, frame_rate: 30, created_at: new Date(Date.now() - 86400000).toISOString(), expires_at: new Date(Date.now() + 60 * 86400000).toISOString(), inspected_at: new Date().toISOString() },
        ],
    };
    if (path === '/api/v1/library/masters' && req.method === 'GET') return send(res, 200, { enabled: true, masters: FILES.masters });
    if (path === '/api/v1/library/editor-renders' && req.method === 'GET') return send(res, 200, { enabled: true, renders: FILES.renders });
    m = path.match(/^\/api\/v1\/library\/(masters|editor-renders)\/([^/]+)\/asset$/);
    if (m && req.method === 'GET') {
        const f = FILES[m[1] === 'masters' ? 'masters' : 'renders'].find((x) => x.id === m[2]);
        if (!f) return send(res, 404, { error: 'not_found' });
        return send(res, 200, { url: `http://localhost:${PORT}/asset.png`, mime_type: 'video/mp4', size_bytes: f.size_bytes, sha256: f.sha256, expires_in: 900, asset_expires_at: f.expires_at });
    }
    if (path === '/api/presets')
        return send(res, 200, {
            presets: [
                { id: 'mock-hero', title: 'Studio Product Shot', category: 'PRODUCTS', modelId: 'nano-banana', modelName: 'Nano Banana', modality: 'text-to-image', prompt: 'A glossy product on black acrylic, soft rim light, 4k.', needs: null, durationSeconds: null, credits: 5, gated: false, isNew: true, previewUrl: null, posterUrl: null, previewAspect: '1 / 1' },
                { id: 'mock-orbit', title: 'Orbit Reveal', category: 'PRODUCTS', modelId: 'kling-3', modelName: 'Kling 3', modality: 'text-to-video', prompt: 'A smooth 360-degree orbit around the product, cinematic lighting.', needs: null, durationSeconds: 10, credits: 135, gated: false, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '9 / 16' },
                { id: 'mock-lookbook', title: 'Lookbook Spread', category: 'FASHION', modelId: 'nano-banana', modelName: 'Nano Banana', modality: 'text-to-image', prompt: 'A fashion lookbook spread, warm studio light.', needs: null, durationSeconds: null, credits: 5, gated: false, isNew: true, previewUrl: null, posterUrl: null, previewAspect: '1 / 1' },
                { id: 'mock-runway', title: 'Runway Walk', category: 'FASHION', modelId: 'kling-3', modelName: 'Kling 3', modality: 'text-to-video', prompt: 'A model walks a runway, slow motion.', needs: null, durationSeconds: 5, credits: 135, gated: false, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '9 / 16' },
                { id: 'mock-neon', title: 'Neon Portrait', category: 'PORTRAITS', modelId: 'nano-banana', modelName: 'Nano Banana', modality: 'text-to-image', prompt: 'A neon-lit portrait at night.', needs: null, durationSeconds: null, credits: 5, gated: false, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '1 / 1' },
                { id: 'mock-drone', title: 'Drone Sunrise', category: 'CINEMATIC', modelId: 'kling-3', modelName: 'Kling 3', modality: 'text-to-video', prompt: 'A drone rises over a misty valley at sunrise.', needs: null, durationSeconds: 8, credits: 135, gated: false, isNew: true, previewUrl: null, posterUrl: null, previewAspect: '9 / 16' },
                { id: 'mock-sneaker', title: 'Sneaker Drop', category: 'PRODUCTS', modelId: 'nano-banana', modelName: 'Nano Banana', modality: 'text-to-image', prompt: 'A sneaker floating over a pastel gradient.', needs: null, durationSeconds: null, credits: 5, gated: false, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '1 / 1' },
                { id: 'mock-latte', title: 'Latte Pour', category: 'FOOD', modelId: 'kling-3', modelName: 'Kling 3', modality: 'text-to-video', prompt: 'Milk poured into espresso, macro shot.', needs: null, durationSeconds: 5, credits: 135, gated: false, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '9 / 16' },
                { id: 'mock-poster', title: 'Event Poster', category: 'DESIGN', modelId: 'nano-banana', modelName: 'Nano Banana', modality: 'text-to-image', prompt: 'A bold event poster, big type.', needs: null, durationSeconds: null, credits: 5, gated: false, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '1 / 1' },
                { id: 'mock-copy-only', title: 'Copy Only Dance', category: 'CINEMATIC', modelId: 'kling-3', modelName: 'Kling 3', modality: 'image-to-video', prompt: 'Image 1 dances with Image 2.', promptOrigin: 'community-source-exact', sourcePrompt: 'Image 1 dances with Image 2.', sourcePromptOrigin: 'community-source-exact', sourcePromptStatus: 'exact', sourcePromptRunnable: false, sourcePromptIssues: ['more-than-one-reference-image', 'source-input-contract-not-wired'], needs: null, durationSeconds: 5, credits: 135, gated: false, isNew: true, previewUrl: null, posterUrl: null, previewAspect: '9 / 16' },
                { id: 'mock-gated', title: 'Hidden Gated One', category: 'CINEMATIC', modelId: 'veo-fast', modelName: 'Veo', modality: 'text-to-video', prompt: 'x', needs: null, durationSeconds: 5, credits: 45, gated: true, isNew: false, previewUrl: null, posterUrl: null, previewAspect: '9 / 16' },
            ],
        });

    if (!req.headers.authorization?.startsWith('Bearer ')) return send(res, 401, { error: 'not_authenticated' });
    if (path === '/api/v1/music/playlists' || path.startsWith('/api/v1/music/playlists/')) {
        const songs = state.musicLibraryFixture === 'empty' ? [] : [...MUSIC_SONGS, ...mockMusicRemixSongs].filter(song => !state.deleted.has(song.job_id));
        const reply = mockPlaylists(req.method, path, body, songs);
        return send(res, reply.status, reply.body);
    }
    if (req.method === 'GET' && path.startsWith('/api/v1/social/developer/')) {
        if (brandHeader === BRAND_VIEW || brandHeader === BRAND_CLIENT) return send(res, 403, { error: 'brand_role_forbidden' });
        if (state.socialPlan !== 'publish') return send(res, 402, { error: 'publish_plan_required' });
        if (path === '/api/v1/social/developer/keys') return send(res, 200, { keys: [] });
        if (path === '/api/v1/social/developer/webhooks') return send(res, 200, { endpoints: [], deliveries: [] });
        if (path === '/api/v1/social/developer/logs') return send(res, 200, { logs: [] });
    }
    const bestCut = mockBestCut(req.method, path, url.search || '', body, state, process.env.MOCK_BEST_CUT);
    if (bestCut) return send(res, bestCut.status, bestCut.body);
    if (path === '/api/v1/uploads' && req.method === 'POST') {
        const allowed = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/mpeg', 'audio/wav'];
        if (!allowed.includes(body.content_type)) return send(res, 400, { error: 'upload_type_not_allowed' });
        if (typeof body.size_bytes === 'number' && body.size_bytes > 100_000_000) return send(res, 400, { error: 'upload_too_large' });
        const id = randomUUID();
        return send(res, 200, {
            key: `uploads/mock/${id}`,
            upload_url: `http://localhost:${PORT}/mock-upload/${id}`,
            content_type: body.content_type,
            expires_in: 900,
        });
    }
    if (path === '/api/v1/wins') {
        const result = mockWins(req.method, process.env.YOUR_WINS_ENABLED === 'true');
        return send(res, result.status, result.body);
    }
    if (path === '/api/credit-packs') return send(res, 200, { packs: [
        { id: 'ios-156', store_product_id: 'ai.veyrnox.credits.156', credits: 1050, price_usd_cents: 999 },
        { id: 'ios-392', store_product_id: 'ai.veyrnox.credits.392', credits: 2620, price_usd_cents: 2499 },
        { id: 'ios-1177', store_product_id: 'ai.veyrnox.credits.1177', credits: 7870, price_usd_cents: 7499 },
    ] });
    if (path === '/api/v1/checkin') {
        const result = mockCheckin(req.method, req.headers.authorization || 'dev', state, process.env.CHECKIN_ENABLED === 'true');
        return send(res, result.status, result.body);
    }
    if (path === '/api/v1/balance') return send(res, 200, { balance: state.balance, free_credits: state.free, free_expires_at: null });
    if (path === '/api/v1/ledger' && req.method === 'GET') return send(res, 200, {
        entries: [
            { id: '77777777-7777-4777-8777-777777777771', delta: -9, free_delta: 0, kind: 'generation', created_at: '2026-10-22T19:10:00Z' },
            { id: '77777777-7777-4777-8777-777777777772', delta: 250, free_delta: 10, kind: 'signup_grant', created_at: '2026-10-18T09:00:00Z' },
        ],
        next: null,
    });
    if (path === '/api/v1/ledger/usage' && req.method === 'GET') return send(res, 200, { spent: { day: 11, week: 26, month: 43 }, truncated: false });
    if (path === '/api/v1/top-ups' && req.method === 'GET') return send(res, 200, {
        top_ups: [{ id: '88888888-8888-4888-8888-888888888881', credits: 250, price_usd_cents: 1999, status: 'credited', created_at: '2026-10-18T09:00:00Z' }],
        next: null,
    });
    if (path === '/api/v1/creator-profile') {
        if (req.method === 'GET') return send(res, 200, state.vibe.status === 'none' ? { status: 'none' } : { status: state.vibe.status, answers: state.vibe.answers });
        if (req.method === 'PUT') { state.vibe = { status: 'completed', answers: body }; return send(res, 200, { status: 'completed', answers: body, changed: true }); }
        if (req.method === 'DELETE') { state.vibe = { status: 'none', answers: {} }; return send(res, 200, { reset: true }); }
    }
    if (path === '/api/v1/creator-profile/skip' && req.method === 'POST') {
        if (state.vibe.status === 'none') state.vibe = { status: 'skipped', answers: {} };
        return send(res, 200, { status: state.vibe.status, changed: true });
    }
    if (path === '/api/v1/referrals') return send(res, 200, { enabled: true, code: state.referral.code, referred: state.referral.referred, pending: 393, earned: 1257, program: { percent: 10, months: 12, steps: [{ friends: 1, percent: 5 }, { friends: 3, percent: 10 }, { friends: 10, percent: 15 }], paying: 4 } });
    if (path === '/api/v1/referrals/attach' && req.method === 'POST') {
        if (body.code === state.referral.code) return send(res, 400, { error: 'self_referral' });
        if (state.referral.attached) return send(res, 409, { error: 'already_attached' });
        state.referral.attached = true;
        return send(res, 200, { attached: true });
    }
    if (path === '/api/v1/subscriptions' && req.method === 'GET') return send(res, 200, { subscription: null });
    if (path === '/api/v1/store-purchases/customer') return send(res, 200, { rc_customer_id: '3f2b8a52-6c0e-4d7a-9b1f-0a1b2c3d4e5f', sales_open: process.env.MOCK_SALES_OPEN === 'true' });
    if (path === '/api/v1/social/plan') return send(res, 200, { plans: [], entitlement: { tier: 'publish', account_limit: 5, analytics_days: 366, best_time_enabled: true, subscription: { source: 'stripe', status: 'active', current_period_end: '2026-11-20T12:00:00Z', cancel_at_period_end: false } } });

    // Cinema comments (ADR-0142, server ADR-0081): read hides blocked authors (as the real read does), a submit waits for
    // review, a report returns open, and a repeated Idempotency-Key is a replay.
    if (path === '/api/v1/cinema/comments') {
        const UUIDRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (req.method === 'GET') {
            if (!UUIDRE.test(url.searchParams.get('content_id') || '')) return send(res, 400, { error: 'invalid_query' });
            return send(res, 200, {
                comments: state.comments.filter((c) => !state.blocks.has(c.username)).map((c) => ({ ...c, own: false })),
                own_comments: state.ownComments,
                next_cursor: null,
            });
        }
        if (req.method === 'POST') {
            const key = String(req.headers['idempotency-key'] || '');
            if (!UUIDRE.test(key)) return send(res, 400, { error: 'invalid_idempotency_key' });
            if (state.commentKeys.has(key)) return send(res, 200, { ...state.commentKeys.get(key), idempotent: true });
            let out;
            if (body.action === 'submit') {
                if (typeof body.body !== 'string' || !body.body.trim() || body.body.length > 2000) return send(res, 400, { error: 'invalid_body' });
                if (/profile/i.test(body.body)) return send(res, 403, { error: 'profile_required' });
                const id = randomUUID();
                state.ownComments.unshift({ id, body: body.body, status: 'pending', created_at: new Date().toISOString() });
                out = { id, status: 'pending' };
            } else if (body.action === 'report') {
                if (!UUIDRE.test(body.comment_id || '') || !['spam', 'abuse', 'privacy', 'rights', 'other'].includes(body.category) || typeof body.details !== 'string' || body.details.trim().length < 3) return send(res, 400, { error: 'invalid_body' });
                out = { id: randomUUID(), status: 'open' };
            } else return send(res, 400, { error: 'invalid_body' });
            state.commentKeys.set(key, out);
            return send(res, 201, { ...out, idempotent: false });
        }
    }
    // Cinema blocks (ADR-0141, server ADR-0135): by username, replay-safe, newest first.
    const mb = path.match(/^\/api\/v1\/cinema\/blocks(?:\/([^/]+))?$/);
    if (mb) {
        if (req.method === 'GET' && !mb[1]) return send(res, 200, { blocks: [...state.blocks.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)) });
        if (req.method === 'POST' && !mb[1]) {
            const u = String(body.username || '');
            if (!/^[a-z][a-z0-9_]{2,29}$/.test(u)) return send(res, 400, { error: 'invalid_username' });
            if (u === 'me_myself') return send(res, 400, { error: 'cannot_block_self' });
            if (u === 'nobody_here') return send(res, 404, { error: 'user_not_found' });
            const was = state.blocks.has(u);
            if (!was) state.blocks.set(u, { username: u, display_name: u, created_at: new Date().toISOString() });
            return send(res, was ? 200 : 201, { username: u, blocked: true, already: was });
        }
        if (req.method === 'DELETE' && mb[1]) {
            const was = state.blocks.delete(mb[1]);
            return send(res, 200, { username: mb[1], blocked: false, already: !was });
        }
    }
    if ((m = path.match(/^\/api\/v1\/cinema\/titles\/([^/]+)$/))) {
        const t = CINEMA.find((x) => x.id === m[1]);
        if (!t) return send(res, 404, { error: 'title_not_found' });
        const head = { ...t, creator: { username: t.username, display_name: t.display_name } };
        if (t.content_type === 'SERIES') return send(res, 200, { title: { ...head, seasons: [{ id: randomUUID(), position: 1, title: 'Season 1', episodes: episodes(t.id) }] } });
        return send(res, 200, { title: { ...head, access: t.id === CINEMA[1].id ? 'locked' : 'free', credits: 0 } });
    }
    if (path === '/api/v1/cinema/entitlement' && req.method === 'GET') {
        const id = url.searchParams.get('content_id');
        if (!CINEMA.some((title) => title.id === id)) return send(res, 404, { error: 'content_not_found' });
        return send(res, 200, id === CINEMA[1].id ? { access: 'locked', reason: 'locked', credits: 5 } : { access: 'free', credits: 0 });
    }
    if (path === '/api/v1/cinema/retention' && req.method === 'GET') {
        const contentId = url.searchParams.get('content_id');
        if (contentId) return send(res, 200, {
            saved: state.retention.get(`saved:${contentId}`) === true,
            following_creator: state.retention.get(`creator:${FILM_ID}`) === true,
            following_series: state.retention.get(`series:${FILM_ID}`) === true,
            own_creator: false,
            creator_id: FILM_ID,
            series_id: FILM_ID,
        });
        const kind = url.searchParams.get('kind');
        const items = [...state.retention.entries()].filter(([key, active]) => active && key.startsWith(`${kind}:`)).map(([key]) => {
            const target = key.slice(String(kind).length + 1);
            const title = CINEMA.find((candidate) => candidate.id === target) ?? CINEMA[0];
            return { target_id: target, content_id: title.id, title: title.title, username: title.username, display_name: title.display_name };
        });
        return send(res, 200, { items, next: null });
    }
    if (path === '/api/v1/cinema/retention' && req.method === 'POST') {
        state.retention.set(`${body.kind}:${body.target_id}`, body.active === true);
        return send(res, 200, { active: body.active === true });
    }
    if (path === '/api/v1/cinema/voting' && req.method === 'GET') return send(res, 200, { competitions: [] });
    if (path === '/api/v1/cinema/story-polls' && req.method === 'GET') return send(res, 200, { polls: [] });
    if (path === '/api/v1/cinema/progress' && req.method === 'GET') {
        const items = [...state.progress.entries()].map(([contentId, position]) => {
            const title = CINEMA.find((candidate) => candidate.id === contentId) ?? CINEMA[0];
            return { content_id: contentId, title: title.title, username: title.username, display_name: title.display_name, position_seconds: position, duration_seconds: title.duration_seconds ?? 94 };
        });
        return send(res, 200, { items, next: null });
    }
    if (path === '/api/v1/cinema/progress' && req.method === 'PUT') {
        const position = Math.max(0, Math.floor(Number(body.position_seconds) || 0));
        const completed = position >= 84;
        if (completed) state.progress.delete(body.content_id); else state.progress.set(body.content_id, position);
        return send(res, 200, { recorded: true, completed });
    }
    if (path === '/api/v1/cinema/progress' && req.method === 'DELETE') {
        state.progress.delete(url.searchParams.get('content_id'));
        return send(res, 200, { removed: true });
    }
    if (path === '/api/v1/cinema/play' && req.method === 'POST') {
        if (body.content_id === CINEMA[1].id) return send(res, 503, { error: 'unlocks_not_open' });
        const watch = randomUUID();
        plays.set(body.content_id, { minutes: 0 });
        const seg = (n) => Buffer.from(JSON.stringify({ n })).toString('base64url');
        return send(res, 200, { token: `${seg(1)}.${seg(2)}.${seg(3)}`, customer_code: 'mockcode', expires_at: new Date(Date.now() + PLAY_TTL * 1000).toISOString(), watch_session_id: watch, content_id: body.content_id });
    }
    if (path === '/api/v1/cinema/play/heartbeat' && req.method === 'POST') {
        const p = plays.get(body.content_id) ?? { minutes: 0 };
        p.minutes += body.seconds / 60; plays.set(body.content_id, p);
        // MOCK_FREE_CEILING_SECONDS makes the free monthly ceiling hit after that many reported seconds.
        const limit = Number(process.env.MOCK_FREE_CEILING_SECONDS || 0);
        if (limit && p.minutes * 60 >= limit) return send(res, 200, { recorded: false, access: 'locked', seconds: 0, reason: 'free_ceiling', content_id: body.content_id });
        return send(res, 200, { recorded: true, access: 'free', seconds: body.seconds, content_id: body.content_id });
    }
    if (path === '/api/v1/cinema/audience' && req.method === 'POST') return send(res, 200, { ok: true });
    if (path === '/api/v1/reports' && req.method === 'POST') return send(res, 200, { replayed: false });

    if (path === '/api/v1/help' && req.method === 'POST') {
        const q = String(body.question || '').trim();
        if (!q || q.length > 500) return send(res, 400, { error: 'invalid_question' });
        const credits = /credit|balance|cost|price/i.test(q);
        return send(res, 200, { plan: { message: credits ? 'Your balance is in the credits chip. Every paid action shows its price first.' : 'Open Create, pick a model and describe what you want. The price shows before you start.', target: credits ? 'nav.credits' : 'nav.create', action: 'show_target' } });
    }
    if (path === '/api/v1/chat/models') return send(res, 200, { models: CHAT_MODELS });
    // Development-only native Music contract. It never quotes, spends credits or calls a provider.
    if (path === '/api/v1/music/entitlements' && req.method === 'GET') return send(res, 200, { ...MUSIC_ENTITLEMENTS, balance: state.balance });
    if (path === '/api/v1/music/drafts/custom' && req.method === 'GET') {
        return send(res, 200, { provider_contract: 'crun-suno-v1', draft: state.musicDraft });
    }
    if (path === '/api/v1/music/drafts/custom' && req.method === 'PUT') {
        if (body.provider_contract !== 'crun-suno-v1' || body.draft_id !== state.musicDraft.id) {
            return send(res, 409, { error: 'contract_stale' });
        }
        if (body.revision !== state.musicDraft.revision) {
            return send(res, 409, { error: 'revision_conflict', draft: state.musicDraft });
        }
        state.musicDraft = { ...state.musicDraft, model_id: String(body.model_id || 'ace-step-1.5'),
            lyrics: String(body.lyrics || ''), styles: String(body.styles || ''), title: String(body.title || ''),
            revision: state.musicDraft.revision + 1, updated_at: new Date().toISOString() };
        return send(res, 200, { provider_contract: 'crun-suno-v1', draft: state.musicDraft });
    }
    // Personas and folders (stateful), with the real routes' limits and error codes.
    const count = (fid) => state.threads.filter((t) => t.folder_id === fid).length;
    if (path === '/api/v1/chat/personas' && req.method === 'GET') return send(res, 200, { enabled: true, personas: state.personas });
    if (path === '/api/v1/chat/personas' && req.method === 'POST') {
        const name = String(body.name || '').trim(); const ins = String(body.instructions || '').trim();
        if (!name || name.length > 60) return send(res, 400, { error: 'invalid_persona_name' });
        if (!ins || ins.length > 4000) return send(res, 400, { error: 'invalid_instructions' });
        const p = { id: randomUUID(), name, instructions: ins, model_id: body.model_id ?? null, thinking: body.thinking === true, web: body.web === true };
        state.personas.push(p);
        return send(res, 201, { persona: p });
    }
    m = path.match(/^\/api\/v1\/chat\/personas\/([^/]+)$/);
    if (m) {
        const p = state.personas.find((x) => x.id === m[1]);
        if (!p) return send(res, 404, { error: 'persona_not_found' });
        if (req.method === 'DELETE') { state.personas = state.personas.filter((x) => x !== p); return send(res, 200, { ok: true }); }
        if (req.method === 'PATCH') {
            const name = String(body.name || '').trim(); const ins = String(body.instructions || '').trim();
            if (!name || name.length > 60) return send(res, 400, { error: 'invalid_persona_name' });
            if (!ins || ins.length > 4000) return send(res, 400, { error: 'invalid_instructions' });
            Object.assign(p, { name, instructions: ins, model_id: body.model_id ?? null, thinking: body.thinking === true, web: body.web === true });
            return send(res, 200, { persona: p });
        }
    }
    if (path === '/api/v1/chat/folders' && req.method === 'GET') return send(res, 200, { folders: state.folders.map((f) => ({ ...f, count: count(f.id) })) });
    if (path === '/api/v1/chat/folders' && req.method === 'POST') {
        const name = String(body.name || '').trim();
        if (!name || name.length > 60) return send(res, 400, { error: 'invalid_name' });
        if (state.folders.length >= 5) return send(res, 409, { error: 'FOLDER_LIMIT' });
        const f = { id: randomUUID(), name };
        state.folders.push(f);
        return send(res, 201, { folder: { ...f, count: 0 } });
    }
    m = path.match(/^\/api\/v1\/chat\/folders\/([^/]+)$/);
    if (m) {
        const f = state.folders.find((x) => x.id === m[1]);
        if (!f) return send(res, 404, { error: 'folder_not_found' });
        if (req.method === 'DELETE') { state.folders = state.folders.filter((x) => x !== f); state.threads.forEach((t) => { if (t.folder_id === f.id) t.folder_id = null; }); return send(res, 200, { ok: true }); }
        if (req.method === 'PATCH') { const name = String(body.name || '').trim(); if (!name || name.length > 60) return send(res, 400, { error: 'invalid_name' }); f.name = name; return send(res, 200, { folder: { ...f, count: count(f.id) } }); }
    }
    // Change or delete one chat: { folder_id } alone files it; { system_prompt } sets its instructions.
    m = path.match(/^\/api\/v1\/chat\/threads\/([^/]+)$/);
    if (m && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const t = state.threads.find((x) => x.id === m[1]);
        if (!t) return send(res, 404, { error: 'thread_not_found' });
        if (req.method === 'DELETE') { state.threads = state.threads.filter((x) => x !== t); return send(res, 200, { ok: true }); }
        if ('folder_id' in body) {
            if (body.folder_id !== null && !state.folders.some((f) => f.id === body.folder_id)) return send(res, 404, { error: 'folder_not_found' });
            t.folder_id = body.folder_id; return send(res, 200, { ok: true, folder_id: t.folder_id });
        }
        if ('title' in body || 'pinned' in body) {
            if ('title' in body) { const name = typeof body.title === 'string' ? body.title.trim() : ''; if (!name || name.length > 120) return send(res, 400, { error: 'invalid_title' }); t.title = name; }
            if ('pinned' in body) { if (typeof body.pinned !== 'boolean') return send(res, 400, { error: 'invalid_pinned' }); t.pinned = body.pinned; }
            return send(res, 200, { thread: t });
        }
        if (typeof body.system_prompt === 'string') { t.system_prompt = body.system_prompt; if (!t.title) t.title = 'Chat with a persona'; return send(res, 200, { ok: true }); }
        return send(res, 400, { error: 'invalid_body' });
    }
    // Closing a send by its key (ADR-0067 amendment 11): the mock never holds a job for a stopped send, so it is closed.
    if (path === '/api/v1/chat/sends/close' && req.method === 'POST') {
        if (!/^vx-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(body.idempotency_key))) return send(res, 400, { error: 'invalid_key' });
        return send(res, 200, { closed: true });
    }
    if (path === '/api/v1/chat/threads' && req.method === 'GET') return send(res, 200, { threads: state.threads });
    if (path === '/api/v1/chat/threads' && req.method === 'POST') {
        const t = { id: randomUUID(), model_id: body.model_id, title: null, pinned: false, folder_id: null, updated_at: new Date().toISOString() };
        state.threads.unshift(t); state.messages.set(t.id, []);
        return send(res, 201, { thread: t });
    }
    m = path.match(/^\/api\/v1\/chat\/threads\/([^/]+)(\/messages)?$/);
    if (m) {
        const t = state.threads.find((x) => x.id === m[1]);
        if (!t) return send(res, 404, { error: 'thread_not_found' });
        if (!m[2]) return send(res, 200, { thread: t, messages: state.messages.get(t.id) ?? [] });
        const requestText = String(body.text || '');
        const reply = requestText.includes('BEGIN REVISED LYRICS') && requestText.includes('END REVISED LYRICS')
            ? 'BEGIN REVISED LYRICS\nThrough the longest night, a spark becomes a flame\nMorning finds us brighter, calling out our name\nStep into the daylight, leave the dark behind\nWe were always made to shine\nEND REVISED LYRICS'
            : `Here is a quick take on “${requestText.slice(0, 60)}”: lead with the strongest visual, keep it under ten seconds, and end on the product name.`;
        // Priced like lib/chat.js replyPrice: the catalog base plus the extra for each option chosen; an option the model does not offer is refused.
        const model = CHAT_MODELS.find((x) => x.id === t.model_id) ?? CHAT_MODELS[0];
        const chosen = body.options ?? {};
        if ((chosen.thinking && !model.options.thinking) || (chosen.web && !model.options.web) || (Array.isArray(body.attachments) && body.attachments.length && !model.options.images)) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: 'option_unavailable' })); }
        const price = model.credits_per_reply + (chosen.thinking ? model.options.thinking.extra_credits : 0) + (chosen.web ? model.options.web.extra_credits : 0) + (Array.isArray(body.attachments) && body.attachments.length ? (model.options.images?.extra_credits ?? 0) : 0);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const ev = (e, d) => res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
        if (body.max_charge_credits !== undefined && price > body.max_charge_credits) return send(res, 409, { error: 'price_changed', expected_credits: price, max_charge_credits: body.max_charge_credits });
        state.balance -= price;
        ev('start', { job_id: randomUUID(), credits: price, balance_after: state.balance });
        let i = 0;
        const timer = setInterval(() => {
            if (i >= reply.length) {
                clearInterval(timer);
                t.title ||= String(body.text || '').slice(0, 40);
                state.messages.get(t.id).push({ id: randomUUID(), role: 'user', content: body.text }, { id: randomUUID(), role: 'assistant', content: reply, credits: price });
                ev('done', { status: 'succeeded', credits_charged: price, balance: state.balance });
                return res.end();
            }
            ev('delta', { text: reply.slice(i, i + 6) }); i += 6;
        }, 40);
        return;
    }

    if (path === '/api/v1/montage/plan' && req.method === 'POST') {
        const brief = typeof body.brief === 'string' ? body.brief.trim() : '';
        const narration = typeof body.narration_text === 'string' ? body.narration_text.trim() : '';
        const aspect = ['9:16', '16:9', '1:1'].includes(body.aspect_ratio) ? body.aspect_ratio : '9:16';
        if (brief.length < 3 || brief.length > 500) return send(res, 400, { error: 'inputs_invalid:brief' });
        if (narration.length > 300 || /[\u0000-\u001F\u007F-\u009F]/.test(narration)) return send(res, 400, { error: 'inputs_invalid:narration_text' });
        const planId = `mock-agent-plan-${randomUUID()}`;
        const idempotencyKey = `agent_${randomUUID()}`;
        const plan = { brief, narration, aspect, credits: 841, idempotencyKey, expiresAt: Math.floor(Date.now() / 1000) + 1800 };
        state.agentPlans.set(planId, plan);
        return send(res, 200, {
            plan_id: planId,
            idempotency_key: idempotencyKey,
            plan: { seconds: 30, summary: `A polished 30-second video built around “${brief.slice(0, 90)}”.`, narration_supported: true },
            credits: plan.credits,
            aspect_ratio: aspect,
            expires_at: plan.expiresAt,
            ...(narration ? { narration_text: narration } : {}),
        });
    }
    if (path === '/api/v1/generations' && req.method === 'POST' && body.model_id === 'video-agent') {
        const plan = state.agentPlans.get(body.inputs?.plan_id);
        if (!plan) return send(res, 400, { error: 'plan_invalid' });
        if (plan.expiresAt <= Math.floor(Date.now() / 1000)) return send(res, 409, { error: 'plan_expired' });
        if (body.idempotency_key !== plan.idempotencyKey) return send(res, 400, { error: 'plan_key_mismatch' });
        if (body.confirmed_credits !== plan.credits) return send(res, 409, { error: 'plan_price_changed' });
        if (body.inputs?.brief !== plan.brief || body.inputs?.aspect_ratio !== plan.aspect || String(body.inputs?.narration_text || '') !== plan.narration) return send(res, 400, { error: 'plan_mismatch' });
        if (state.balance < plan.credits) return send(res, 402, { error: 'insufficient_credits' });
        state.balance -= plan.credits;
        state.agentPlans.delete(body.inputs.plan_id);
        const job = { id: randomUUID(), model_id: 'video-agent', credits: plan.credits, created: Date.now(), label: plan.brief.slice(0, 60), kind: 'brief-to-video' };
        state.jobs.unshift(job);
        return send(res, 200, { job_id: job.id, state: 'SUBMITTED', balance_after: state.balance });
    }
    if (path === '/api/v1/generations' && req.method === 'POST' && body.model_id === 'clip-edit') {
        // Quick edit (ADR-0134): checks the clips like the server does, quotes 3 credits per started 10 s plus 4 for captions,
        // and a confirmed price of 0 is refused with the real price and charges nothing.
        const clips = body.inputs?.clips;
        if (!Array.isArray(clips) || clips.length === 0 || clips.length > 10) return send(res, 400, { error: 'inputs_invalid' });
        let total = 0;
        for (const c of clips) {
            const src = state.jobs.find((x) => x.id === c.asset_id);
            if (!src) return send(res, 404, { error: 'asset_not_found' });
            if (!src.kind.includes('video')) return send(res, 400, { error: 'clip_not_video' });
            if (!(c.in_s >= 0 && c.out_s > c.in_s && c.out_s <= CLIP_LENGTH_S + 0.01)) return send(res, 400, { error: 'clip_range' });
            total += c.out_s - c.in_s;
        }
        if (total > 60.01) return send(res, 400, { error: 'too_long' });
        const credits = 3 * Math.ceil(total / 10) + (body.inputs?.captions ? 4 : 0);
        if (body.confirmed_credits !== credits) return send(res, 409, { error: 'credit_confirmation_mismatch', expected_credits: credits });
        if (state.balance < credits) return send(res, 402, { error: 'insufficient_credits' });
        if (body.max_charge_credits !== undefined && credits > body.max_charge_credits) return send(res, 409, { error: 'price_changed', expected_credits: credits, max_charge_credits: body.max_charge_credits });
        state.balance -= credits;
        const job = { id: randomUUID(), model_id: 'veo-fast', credits, created: Date.now(), label: `Edit of ${clips.length} clip${clips.length > 1 ? 's' : ''}`, kind: 'text-to-video' };
        state.jobs.unshift(job);
        console.log('[mock] clip-edit created');
        return send(res, 200, { job_id: job.id, state: 'SUBMITTED', balance_after: state.balance });
    }
    if (path === '/api/v1/generations' && req.method === 'POST') {
        const model = CATALOG.find((x) => x.id === body.model_id);
        if (!model) return send(res, 400, { error: 'model_id_required' });
        const seconds = body.inputs?.duration_seconds || 5;
        const credits = model.credits * Math.ceil(seconds / 5);
        if (body.confirmed_credits !== undefined && body.confirmed_credits !== credits) return send(res, 409, { error: 'credit_confirmation_mismatch', expected_credits: credits });
        if (state.balance < credits) return send(res, 402, { error: 'insufficient_credits' });
        if (body.max_charge_credits !== undefined && credits > body.max_charge_credits) return send(res, 409, { error: 'price_changed', expected_credits: credits, max_charge_credits: body.max_charge_credits });
        state.balance -= credits;
        const job = { id: randomUUID(), model_id: model.id, credits, created: Date.now(), label: String(body.inputs?.prompt || '').slice(0, 60), kind: model.modality };
        state.jobs.unshift(job);
        return send(res, 200, { job_id: job.id, state: 'SUBMITTED', balance_after: state.balance });
    }
    if (path === '/api/v1/jobs') return send(res, 200, { jobs: [...musicVideoJobs().filter(j => !state.deleted.has(j.job_id)), ...state.jobs.map(jobView)], next: null });
    // GET /api/v1/jobs/:id/media-info (server PR #1289): the real length of a finished video. A job whose prompt says
    // "nolength" answers 422 so the app's player fallback can be seen.
    m = path.match(/^\/api\/v1\/jobs\/([^/]+)\/media-info$/);
    if (m && req.method === 'GET') {
        const j = state.jobs.find((x) => x.id === m[1]);
        // Music-video shots and joins serve the same MP4 fixture as standard video jobs.
        const status = j ? jobState(j) : musicVideoJob(m[1])?.state;
        if (state.deleted.has(m[1]) || status !== 'succeeded') return send(res, 404, { error: 'not_found' });
        if (j && qaAssetKind(j) !== 'video') return send(res, 400, { error: 'not_video' });
        if (/nolength/i.test(j?.label || '')) return send(res, 422, { error: 'unreadable' });
        return send(res, 200, { seconds: CLIP_LENGTH_S, width: 320, height: 568, size_bytes: 40099, mime_type: 'video/mp4' });
    }
    m = path.match(/^\/api\/v1\/jobs\/([^/]+)(\/asset)?$/);
    if (m) {
        // DELETE /api/v1/jobs/:id (ADR-0116): a repeat answers replayed; a job still running or whose prompt says "held" is refused.
        if (req.method === 'DELETE' && !m[2]) {
            if (musicVideoJob(m[1])?.state === 'succeeded') { state.deleted.add(m[1]); return send(res, 200, { deleted: true, replayed: false }); }
            const target = state.jobs.find((x) => x.id === m[1]);
            if (!target) return state.deleted.has(m[1]) ? send(res, 200, { deleted: true, replayed: true }) : send(res, 404, { error: 'not_found' });
            if (jobState(target) !== 'succeeded') return send(res, 409, { error: 'job_in_progress' });
            if (/held/i.test(target.label || '')) return send(res, 409, { error: 'job_on_hold' });
            state.jobs = state.jobs.filter((x) => x.id !== m[1]);
            state.deleted.add(m[1]);
            return send(res, 200, { deleted: true, replayed: false });
        }
        const part = !state.deleted.has(m[1]) && musicVideoJob(m[1]);
        if (part && !m[2]) return send(res, 200, part);
        if (part?.state === 'succeeded') return send(res, 200, jobAsset({ kind: 'text-to-video' }, url.origin));
        const j = state.jobs.find((x) => x.id === m[1]);
        if (!j) return send(res, 404, { error: 'not_found' });
        if (!m[2]) return send(res, 200, { state: jobState(j), credits: j.credits, model_id: j.model_id });
        return send(res, 200, jobAsset(j, url.origin));
    }
    return send(res, 404, { error: 'not_found' });
}).listen(PORT, () => console.log(`mock server on http://localhost:${PORT}`));
