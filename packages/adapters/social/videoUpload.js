// Video for the networks that take the bytes from us instead of fetching a URL: X and LinkedIn (ADR-0093 amendment 1).
// One sweep tick uploads the whole file and saves its id; later ticks wait for processing, mark, then create the post.
// An upload is private until that post exists, so one that stops before its id is saved is simply started again.
import { bearer } from './common.js';
import { linkedinHeaders, createLinkedinPost } from './linkedin.js';
import { createXPost } from './twitter.js';
import { continuation, uncertain, videoProviderFetch } from './videoPublishing.js';

const X = 'https://api.x.com/2/media/upload';
const LINKEDIN = 'https://api.linkedin.com/rest/videos';
const X_PART_BYTES = 4 * 1024 * 1024; // X accepts 8 MB and recommends 5 MB or less.
const MAX_PART_BYTES = 16 * 1024 * 1024; // Only one part is ever held in Worker memory.
const UPLOAD_LIMIT_MS = 2 * 60 * 1000; // With videoDispatch's window for starting uploads, well inside the 15-minute stale claim.
const X_ID = /^\d{1,19}$/, VIDEO_URN = /^urn:li:video:[A-Za-z0-9_-]{1,100}$/, MEMBER_ID = /^[A-Za-z0-9_-]{1,64}$/;

const send = (fetcher, url, init, timeout = 15000) => fetcher(url, { ...init, signal: AbortSignal.timeout(timeout) });
// A busy or broken status endpoint says nothing about the video; the two-hour limit still ends the wait.
const isBusy = response => response.status === 429 || response.status >= 500;
const failed = (code, response) => new Error(`${code}_${response.status}`);
const jsonPost = (headers, body) => ({ method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function readPart(url, first, last, total, fetcher) {
    const response = await send(fetcher, url, { headers: { Range: `bytes=${first}-${last}` } }, 20000);
    const isWholeFile = first === 0 && last === total - 1;
    if (response.status !== 206 && !(isWholeFile && response.status === 200)) {
        void response.body?.cancel().catch(() => {});
        throw new Error('source_fetch_failed');
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== last - first + 1) throw new Error('source_fetch_failed');
    return bytes;
}

async function uploadParts(parts, { mediaUrl, sizeBytes, clock = Date.now }, fetcher, put) {
    const receipts = [], startedAt = clock();
    for (const [index, part] of parts.entries()) {
        if (clock() - startedAt > UPLOAD_LIMIT_MS) throw new Error('video_upload_timeout');
        receipts.push(await put(await readPart(mediaUrl, part.firstByte, part.lastByte, sizeBytes, fetcher), part, index));
    }
    return receipts;
}

async function runVideoStep({ state = {}, now = Date.now() }, { idPattern, upload, readStatus, publish }, beforePublish) {
    if (state.submission_started) uncertain();
    if (!state.upload_id) return continuation({ upload_id: await upload(), started_at: new Date(now).toISOString() }, now);
    if (typeof state.upload_id !== 'string' || !idPattern.test(state.upload_id)) throw new Error('invalid_provider_id');
    const waiting = continuation(state, now);
    if (await readStatus(state.upload_id) === 'waiting') return waiting;
    await beforePublish();
    return { ok: true, ...await publish(state.upload_id) };
}

/** Needs the media.write scope every X connection already asks for. */
export async function xVideoStep(token, input, fetcher = fetch, beforePublish = async () => {}) {
    const call = videoProviderFetch(fetcher), headers = bearer(token);
    return runVideoStep(input, {
        idPattern: X_ID,
        async upload() {
            const opened = await send(call, `${X}/initialize`, jsonPost(headers, { media_type: 'video/mp4', total_bytes: input.sizeBytes, media_category: 'tweet_video' }));
            const id = (await opened.json().catch(() => null))?.data?.id;
            if (!opened.ok || typeof id !== 'string' || !X_ID.test(id)) throw failed('media_init_failed', opened);
            const parts = Array.from({ length: Math.ceil(input.sizeBytes / X_PART_BYTES) }, (_, i) => (
                { firstByte: i * X_PART_BYTES, lastByte: Math.min((i + 1) * X_PART_BYTES, input.sizeBytes) - 1 }));
            await uploadParts(parts, input, call, async (bytes, _part, index) => {
                const body = new FormData();
                body.set('segment_index', String(index));
                body.set('media', new Blob([bytes], { type: 'video/mp4' }));
                const sent = await send(call, `${X}/${id}/append`, { method: 'POST', headers, body }, 30000);
                if (!sent.ok) throw failed('media_append_failed', sent);
            });
            const closed = await send(call, `${X}/${id}/finalize`, { method: 'POST', headers });
            if (!closed.ok) throw failed('media_finalize_failed', closed);
            return id;
        },
        async readStatus(id) {
            const response = await send(call, `${X}?command=STATUS&media_id=${id}`, { headers });
            const data = (await response.json().catch(() => null))?.data;
            if (isBusy(response)) return 'waiting';
            if (!response.ok || !data) throw failed('video_status_failed', response);
            const status = data.processing_info?.state;
            if (status === 'failed') throw new Error('media_processing_failed');
            if (status === 'pending' || status === 'in_progress') return 'waiting';
            // X leaves processing_info out once there is nothing left to process.
            if (data.processing_info && status !== 'succeeded') throw new Error('invalid_video_status');
            return 'ready';
        },
        publish: id => createXPost(token, { caption: input.caption, mediaIds: [id] }, call),
    }, beforePublish);
}

function linkedinParts(value, sizeBytes) {
    if (!Array.isArray(value) || !value.length) return null;
    let next = 0;
    for (const part of value) {
        let url;
        try { url = new URL(part.uploadUrl); } catch { return null; }
        if (url.protocol !== 'https:' || !url.hostname.endsWith('.linkedin.com') || url.username || url.password || url.port) return null;
        if (part.firstByte !== next || !Number.isSafeInteger(part.lastByte) || part.lastByte < next || part.lastByte - next >= MAX_PART_BYTES) return null;
        next = part.lastByte + 1;
    }
    return next === sizeBytes ? value : null;
}

/** Uses w_member_social, the permission image posts already have. */
export async function linkedinVideoStep(token, input, fetcher = fetch, beforePublish = async () => {}) {
    if (!MEMBER_ID.test(input.externalAccountId)) throw new Error('invalid_provider_id');
    const call = videoProviderFetch(fetcher), headers = linkedinHeaders(token), owner = `urn:li:person:${input.externalAccountId}`;
    return runVideoStep(input, {
        idPattern: VIDEO_URN,
        async upload() {
            const opened = await send(call, `${LINKEDIN}?action=initializeUpload`, jsonPost(headers, {
                initializeUploadRequest: { owner, fileSizeBytes: input.sizeBytes, uploadCaptions: false, uploadThumbnail: false },
            }));
            const value = (await opened.json().catch(() => null))?.value;
            const parts = linkedinParts(value?.uploadInstructions, input.sizeBytes);
            if (!opened.ok || !parts || typeof value.video !== 'string' || !VIDEO_URN.test(value.video)) throw failed('video_init_failed', opened);
            const uploadedPartIds = await uploadParts(parts, input, call, async (body, part) => {
                // The upload address is already signed; the account token must not be sent to it.
                const sent = await send(call, part.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body }, 30000);
                const receipt = sent.headers.get('etag');
                if (!sent.ok || !receipt) throw failed('video_upload_failed', sent);
                return receipt;
            });
            const closed = await send(call, `${LINKEDIN}?action=finalizeUpload`, jsonPost(headers, {
                finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken ?? '', uploadedPartIds },
            }));
            if (!closed.ok) throw failed('video_finalize_failed', closed);
            return value.video;
        },
        async readStatus(id) {
            const response = await send(call, `${LINKEDIN}/${encodeURIComponent(id)}`, { headers });
            const status = (await response.json().catch(() => null))?.status;
            if (isBusy(response)) return 'waiting';
            if (!response.ok) throw failed('video_status_failed', response);
            if (status === 'PROCESSING_FAILED') throw new Error('linkedin_video_failed');
            if (status === 'PROCESSING' || status === 'WAITING_UPLOAD') return 'waiting';
            if (status !== 'AVAILABLE') throw new Error('invalid_video_status');
            return 'ready';
        },
        publish: id => createLinkedinPost(token, { author: owner, caption: input.caption, content: { media: { id } } }, call),
    }, beforePublish);
}
