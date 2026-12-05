import { spawn } from 'node:child_process';

// The music video join (ADR-0381): Concat's export of the muted shots came out silent on the first live
// purchase (2026-12-04, mean -91 dB), so the song segment is put on the exported file with ffmpeg instead.
const MAX_IN_SECONDS = 3600;
const MAX_LEN_SECONDS = 600;
const MUX_TIMEOUT_MS = 5 * 60000;

/** Absent is an ordinary render. A present value must name a downloaded source and bounded seconds. */
export function validAudioMux(mux, sourceIds) {
    if (mux === undefined) return true;
    if (!mux || typeof mux !== 'object' || Array.isArray(mux)) return false;
    if (Object.keys(mux).some(k => !['source_id', 'in_seconds', 'len_seconds'].includes(k))) return false;
    const { source_id: id, in_seconds: start, len_seconds: length } = mux;
    return typeof id === 'string' && sourceIds.includes(id)
        && typeof start === 'number' && Number.isFinite(start) && start >= 0 && start <= MAX_IN_SECONDS
        && typeof length === 'number' && Number.isFinite(length) && length > 0 && length <= MAX_LEN_SECONDS;
}

/** An argument array, never a shell string. Video is copied; the render's own audio stream is dropped. */
export function ffmpegMuxArgs({ video, audio, output, inSeconds, lenSeconds }) {
    return ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
        '-i', video,
        '-ss', inSeconds.toFixed(3), '-t', lenSeconds.toFixed(3), '-i', audio,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        '-t', lenSeconds.toFixed(3), '-movflags', '+faststart', output];
}

/** Writes `output`: the picture of `video` with the song segment as its only audio. Any failure throws. */
export function muxSongAudio({ video, audio, output, inSeconds, lenSeconds, signal, spawnImpl = spawn, timeoutMs = MUX_TIMEOUT_MS }) {
    return new Promise((resolve, reject) => {
        const failed = () => reject(new Error('audio_mux_failed'));
        let child;
        try { child = spawnImpl('ffmpeg', ffmpegMuxArgs({ video, audio, output, inSeconds, lenSeconds }), { stdio: 'ignore' }); }
        catch { failed(); return; }
        const stop = () => child.kill('SIGKILL');
        const timer = setTimeout(stop, timeoutMs);
        signal?.addEventListener('abort', stop, { once: true });
        const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop); };
        child.on('error', () => { done(); failed(); });
        child.on('close', code => { done(); if (code === 0) resolve(); else failed(); });
    });
}
