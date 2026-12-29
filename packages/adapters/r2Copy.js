/**
 * Copy a provider-hosted output into our R2 bucket (split out of r2.js to
 * keep that file under the 500-line limit). The SigV4 client stays in r2.js;
 * this module owns the part that fetches from a URL a provider handed us,
 * which is the SSRF-sensitive half: host allowlist, no redirects, size cap.
 */

import { readBoundedBody } from '../../lib/boundedBody.js';
import { putObject, sha256Hex } from './r2.js';
import { sniffProviderOutputType } from '../../lib/providerOutputType.js';
import { flacToWav, looksLikeFlac } from '../../lib/flacToWav.js';
import { errorReason } from '../../lib/logReasons.js';

// Hosts each provider serves generated assets from. Anything else is refused
// by copyUrlToR2 — the URL arrives in a provider payload, never trusted
// blindly, and each provider's copy may only fetch from that provider's CDN.
// ponytail: kie's list is from its docs examples (tempfile/templateb
// .aiquickdraw.com); confirm against a live output before activating a kie row.
const CRUN_MEDIA_HOSTS = ['tempfile.mediaoss.bar', 'static.mediaoss.bar'];
const SOURCE_HOSTS = {
    // Exact hosts observed on verified 2K GrsAI outputs (ADR-0020).
    grsai: { hosts: ['file1.aitohumanize.com', 'file2.aitohumanize.com', 'file3.aitohumanize.com', 'file4.aitohumanize.com', 'file5.aitohumanize.com', 'file6.aitohumanize.com', 'file7.aitohumanize.com', 'file8.aitohumanize.com'], suffixes: [] },
    fal: { hosts: ['fal.media', 'fal.run', 'fal.ai'], suffixes: ['.fal.media', '.fal.run', '.fal.ai'] },
    kie: { hosts: [], suffixes: ['.aiquickdraw.com'] },
    // Content endpoint needs our API key, so the exact API host only.
    openrouter: { hosts: ['openrouter.ai'], suffixes: [] },
    // Deliberately empty until one live output has been fetched by
    // scripts/verify-byteplus-endpoints.mjs and its host recorded in the
    // activating migration's header (ADR-0058). An empty list refuses every
    // copy, and the rows are inactive, so nothing can be debited against it.
    byteplus: { hosts: [], suffixes: [] },
    // Crun's output hosts as seen on the paid probes (scripts/probe-crun.mjs, 2026-10-24): Veo clips at
    // tempfile.mediaoss.bar and the Seedance 2.0 Fast clip at static.mediaoss.bar. Crun keeps outputs 14 days, so
    // the sweep copies at once. Exact hosts only. Nothing fetches from them unless CRUN_ENABLED is "true" and a
    // Crun route is active.
    crun: { hosts: CRUN_MEDIA_HOSTS, suffixes: [] },
    // The 2026-12-29 Muse 2 portrait test returned this exact host in Crun TaskInfo.
    crunMuse: { hosts: [...CRUN_MEDIA_HOSTS, 'getapib.org'], suffixes: [] },
    // Suno audio is its own allowlist, separate from video. The paid probe (2026-11-23, task 838759d0) saw the MP3 served
    // straight from audiostream.kie.ai/stream/<id>.mp3: HTTP 200, no redirect, audio/mpeg, ID3 tag, no-store. Exact host only.
    crunAudio: { hosts: ['audiostream.kie.ai'], suffixes: [] },
};
// Providers whose output download carries our API key. The key may only go to
// a host in that provider's list above, which for these is its own API host.
const AUTHENTICATED_SOURCES = new Set(['openrouter']);
// ponytail: 100 MB cap, the Worker holds the body in memory. Stream to R2 multipart if outputs grow.
const COPY_MAX_BYTES = 100 * 1024 * 1024;

export function isAllowedSourceHost(hostname, provider) {
    const allow = Object.prototype.hasOwnProperty.call(SOURCE_HOSTS, provider) ? SOURCE_HOSTS[provider] : null;
    if (!allow) return false;
    const h = String(hostname || '').toLowerCase();
    return allow.hosts.includes(h) || allow.suffixes.some((s) => h.endsWith(s));
}

/** Read a ReadableStream into bytes; returns null once `maxBytes` is exceeded. */
async function readCapped(stream, maxBytes) {
    if (!stream) return new Uint8Array(0);
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            return null;
        }
        chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
}

/**
 * Convenience: fetch a URL and stream the bytes into R2. Used by the
 * provider webhooks to copy a provider-hosted output into our bucket
 * before it expires. `provider` selects that provider's CDN allowlist;
 * it defaults to fal so the existing fal webhook is unchanged.
 */
/** ISO base media (MP4/MOV): bytes 4..8 are 'ftyp'. */
const isMp4 = (b) => b.length >= 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
// A ZIP archive opens with a local file header, 'PK' 03 04 (APPNOTE 4.3.7).
const isZip = (b) => b.length >= 30 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/**
 * `expectMp4`: the output must be an MP4 whatever its Content-Type says. fal's
 * compose serves application/octet-stream (Auto Short slice 0), so the type is
 * taken from the bytes and anything else is refused.
 *
 * `expectZip`: the same for an archive. The generic sniffer serves media only, so a
 * ZIP would otherwise be stored as application/octet-stream, and the Music stem
 * readers, which ask for application/zip, would never find it (0480).
 *
 * `expectAudio`: the magic-byte result must be an audio MIME.
 *
 * `totalDeadline`: `timeoutMs` bounds the whole copy, the PUT included, and a
 * failure is returned rather than thrown (ADR-0387's second take). Without it
 * the deadline covers the source fetch and body only, and the PUT keeps its own.
 *
 * `flacToWav`: a FLAC output is stored as the PCM WAV it decodes to (lossless, same
 * format), so Music editing and local renders can read it. Anything else is stored
 * as it is, and a FLAC that fails to decode is stored as FLAC.
 */
export async function copyUrlToR2(sourceUrl, r2Key, cfg, { timeoutMs = 30000, maxBytes = COPY_MAX_BYTES, provider = 'fal', authorization, expectMp4 = false, expectZip = false, expectAudio = false, flacToWav: convertFlac = false, totalDeadline = false } = {}) {
    // Outbound fetch targets must be constants or provider CDNs (CLAUDE.md
    // OWASP #10). The URL comes from a provider payload, so pin the host.
    let parsed;
    try { parsed = new URL(sourceUrl); } catch { return { ok: false, error: 'source url invalid' }; }
    if (provider === 'crunMuse' && (!expectMp4 || parsed.port || parsed.username || parsed.password)) {
        return { ok: false, error: 'source host not allowed' };
    }
    if (parsed.protocol !== 'https:' || !isAllowedSourceHost(parsed.hostname, provider)) {
        if (provider === 'crunAudio') console.error('R2 copy audio source host not verified');
        else console.error('R2 copy source host not allowed:', parsed.hostname);
        return { ok: false, error: 'source host not allowed' };
    }
    if (authorization && !AUTHENTICATED_SOURCES.has(provider)) return { ok: false, error: 'source auth not allowed' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        let src;
        try {
            // 'manual', not 'error': the Workers runtime rejects redirect: 'error'
            // ("won't be implemented since it does not make sense at the edge"),
            // which failed every copy. 'manual' still never follows a redirect —
            // a 3xx comes back as a non-ok response and is refused below, so a
            // redirect cannot walk the fetch off the allowlisted fal CDN host.
            src = await fetch(parsed.toString(), {
                signal: controller.signal,
                redirect: 'manual',
                headers: authorization ? { Authorization: authorization } : undefined,
            });
        } catch (err) {
            const msg = provider === 'crunAudio' ? 'audio_source_fetch_failed' : err && err.message;
            console.error('R2 copy source fetch failed:', provider === 'crunAudio' ? msg : `source_fetch_failed ${errorReason(err)}`);
            return { ok: false, error: `fetch source: ${msg}` };
        }
        if (!src.ok) {
            if (provider === 'crunAudio') console.error('audio_source_http_failed');
            else console.error('R2 copy source non-ok:', src.status);
            return { ok: false, error: `source ${src.status}` };
        }
        const declared = Number(src.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > maxBytes) {
            return { ok: false, error: 'source too large' };
        }
        // The provider's own content-type is attacker-influenceable (its value
        // comes from whatever the model host serves) and was stored verbatim
        // on the asset, so an output served as text/html became an HTML
        // document under a presigned URL of ours (audit 2026-09-23). The type
        // is decided from the bytes below instead; this is only the fallback
        // for a format the sniffer does not know.
        let contentType = 'application/octet-stream';
        // Body read is kept inside the timeout window so a hung stream still aborts.
        let bytes;
        try {
            bytes = totalDeadline
                ? await readBoundedBody(src.body, maxBytes, controller.signal)
                : await readCapped(src.body, maxBytes);
        } catch (err) {
            if (totalDeadline && err?.status === 413) return { ok: false, error: 'source too large' };
            const msg = provider === 'crunAudio' ? 'audio_source_body_failed' : err && err.message;
            console.error('R2 copy source body read failed:', provider === 'crunAudio' ? msg : `source_read_failed ${errorReason(err)}`);
            return { ok: false, error: `read source: ${msg}` };
        }
        if (!bytes) return { ok: false, error: 'source too large' };
        if (expectMp4) {
            if (!isMp4(bytes)) return { ok: false, error: 'source not mp4' };
            contentType = 'video/mp4';
        } else if (expectZip) {
            if (!isZip(bytes)) return { ok: false, error: 'source not zip' };
            contentType = 'application/zip';
        } else {
            // One of the media types we actually serve, or nothing: an unknown
            // format is stored as a download rather than as something a
            // browser will render.
            contentType = sniffProviderOutputType(bytes) || 'application/octet-stream';
            if (contentType === 'audio/wav') normalizeStreamingWav(bytes);
            if (convertFlac && looksLikeFlac(bytes)) {
                try {
                    bytes = flacToWav(bytes).wav;
                    contentType = 'audio/wav';
                } catch {
                    console.error('R2 copy FLAC to WAV failed, storing FLAC: audio_conversion_failed');
                }
            }
            if (expectAudio && !contentType.startsWith('audio/')) return { ok: false, error: 'source not audio' };
        }
        // Hash the provider's bytes before they are stored, so the digest
        // describes what the user receives (ADR-0025 option E). The delivery
        // path is byte-preserving, so this value stays true of the served
        // file — which is what lets a holder of a file check it against our
        // record instead of taking our word for it.
        const sha256 = await sha256Hex(bytes);
        // putObject carries its own S3_TIMEOUT_MS deadline; this function's
        // controller covers it only when the caller asked for `totalDeadline`.
        if (totalDeadline) controller.signal.throwIfAborted();
        const put = await putObject(r2Key, bytes, contentType, cfg, {
            fixedErrorCodes: provider === 'crunAudio',
            signal: totalDeadline ? controller.signal : undefined,
        });
        if (!put.ok) return put;
        return { ok: true, r2Key: put.r2Key, size: put.size, mimeType: contentType, sha256 };
    } catch (error) {
        if (!totalDeadline) throw error;
        console.error('audio_copy_failed');
        return { ok: false, error: 'audio_copy_failed' };
    } finally {
        clearTimeout(timer);
    }
}

/** Finalize the streaming PCM header emitted by the stock speech provider.
 * Only touch the known pair of placeholder lengths in a canonical 44-byte header.
 * Run on the complete capped output before hashing, never on uploads or partial reads.
 */
function normalizeStreamingWav(bytes) {
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length <= 44 || header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645 ||
        header.getUint32(12) !== 0x666d7420 || header.getUint32(36) !== 0x64617461) return;
    if (header.getUint32(4, true) !== 0x7fffffbf || header.getUint32(40, true) !== 0x7fffff9b ||
        header.getUint32(16, true) !== 16 || header.getUint16(20, true) !== 1 || header.getUint16(34, true) !== 16) return;
    const align = header.getUint16(32, true);
    const rate = header.getUint32(24, true);
    if (!align || align !== 2 * header.getUint16(22, true) || !rate ||
        rate * align !== header.getUint32(28, true) || (bytes.length - 44) % align) return;
    header.setUint32(4, bytes.length - 8, true);
    header.setUint32(40, bytes.length - 44, true);
}
