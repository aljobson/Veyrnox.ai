// Development fixtures only. A PCM WAV lets the native audio player exercise real audio.
import { createHash } from 'node:crypto';
// About eight seconds of music (a C, Am, F, G loop with bass, kick and hi-hat at 92 BPM), built here so there is
// no licensed file; long enough that a preview is still playing when a test looks for Stop.
export function audioFixture() {
    const rate = 22050, bpm = 92, beat = 60 / bpm, bars = 3, samples = Math.round(rate * beat * 4 * bars);
    const mix = new Float32Array(samples);
    const add = (start, length, voice) => {
        const from = Math.round(start * rate), to = Math.min(samples, from + Math.round(length * rate));
        for (let i = from; i < to; i++) mix[i] += voice((i - from) / rate);
    };
    const hz = midi => 440 * 2 ** ((midi - 69) / 12);
    const keys = f => t => Math.exp(-2.2 * t) * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) + 0.12 * Math.sin(6 * Math.PI * f * t));
    const bass = f => t => Math.min(1, t * 80) * Math.exp(-1.4 * t) * Math.sin(2 * Math.PI * f * t);
    const kick = t => Math.exp(-14 * t) * Math.sin(2 * Math.PI * (48 + 110 * Math.exp(-30 * t)) * t);
    let seed = 7; const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 1073741824) - 1;
    const hat = t => Math.exp(-60 * t) * noise();
    const chords = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
    for (let bar = 0; bar * 4 * beat * rate < samples; bar++) {
        const chord = chords[bar % chords.length], start = bar * 4 * beat;
        for (const [n, note] of chord.entries()) add(start + n * 0.02, 4 * beat, t => 0.16 * keys(hz(note))(t));
        add(start + 2 * beat, 2 * beat, t => 0.1 * keys(hz(chord[2] + 12))(t));
        add(start, 2 * beat, t => 0.32 * bass(hz(chord[0] - 24))(t));
        add(start + 2 * beat, 2 * beat, t => 0.28 * bass(hz(chord[0] - 24))(t));
        for (const k of [0, 2, 2.5]) add(start + k * beat, 0.4, t => 0.55 * kick(t));
        for (let h = 0; h < 8; h++) add(start + h * beat / 2, 0.08, t => 0.07 * hat(t));
    }
    const peak = mix.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
    const wav = Buffer.alloc(44 + samples * 2);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(26000 * mix[i] / peak), 44 + i * 2);
    return wav;
}
// AVPlayer probes with a short byte range before fetching the rest of a track.
export function serveMedia(req, res, bytes, type) {
    const headers = { 'content-type': type, 'accept-ranges': 'bytes' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers?.range || '');
    if (!range || req.method === 'HEAD' || (!range[1] && !range[2])) {
        res.writeHead(200, { ...headers, 'content-length': bytes.length });
        return res.end(req.method === 'HEAD' ? undefined : bytes);
    }
    const start = range[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (start > end) {
        res.writeHead(416, { ...headers, 'content-range': `bytes */${bytes.length}` });
        return res.end();
    }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${bytes.length}`, 'content-length': end - start + 1 });
    return res.end(bytes.subarray(start, end + 1));
}

const audio = audioFixture();
export function qaAssetKind(job) {
    const output = job.kind.split('-to-').at(-1);
    return /audio|speech|music/.test(output) ? 'audio' : output.includes('video') ? 'video' : 'image';
}
export function qaAsset(job, origin, includeSize = false) {
    const kind = qaAssetKind(job);
    const [file, mime_type] = { audio: ['audio.wav', 'audio/wav'], video: ['clip.mp4', 'video/mp4'], image: ['asset.png', 'image/png'] }[kind];
    return { url: `${origin}/${file}`, mime_type, expires_in: 900, ...(includeSize && kind === 'audio' ? { size_bytes: audio.length } : {}) };
}
export function mockQaJobs(req, res, url, jobs, jobState, catalog) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    if (url.pathname === '/audio.wav') {
        serveMedia(req, res, audio, 'audio/wav');
        return true;
    }
    const match = url.pathname.match(/^\/api\/v1\/jobs\/([^/]+)\/provenance$/);
    if (!match) return false;
    const job = jobs.find(j => j.id === match[1]);
    const ready = job && jobState(job) === 'succeeded';
    const asset = ready ? qaAsset(job, url.origin) : null;
    const isAudio = asset?.mime_type === 'audio/wav';
    const body = !job ? { error: 'not_found' } : !ready ? { generated: false } : {
        generated: true, model: { id: job.model_id, name: catalog.find(m => m.id === job.model_id)?.name ?? job.model_id },
        credits: job.credits, created_at: new Date(job.created).toISOString(),
        content: { mime_type: asset.mime_type, size_bytes: isAudio ? audio.length : null, sha256: isAudio ? createHash('sha256').update(audio).digest('hex') : null },
    };
    res.writeHead(job ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); return true;
}
