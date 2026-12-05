// Cuts a time range out of a PCM/float WAV file and returns a new, valid WAV. The music video finishing pass sends the
// exact song segment as its audio (ADR-0381 amendment), and the purchase flow admits WAV songs as well as MP3.
const MIN_COVERAGE_SECONDS = 0.001;
const ascii = (b, at, text) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
const le16 = (b, at) => b[at] | (b[at + 1] << 8);
const le32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

/** The WAV bytes for [startSeconds, startSeconds + lengthSeconds), or null when the file or the range is unusable. */
export function sliceWav(bytes, startSeconds, lengthSeconds) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 12 || !ascii(bytes, 0, 'RIFF') || !ascii(bytes, 8, 'WAVE')
        || !Number.isFinite(startSeconds) || !Number.isFinite(lengthSeconds) || startSeconds < 0 || lengthSeconds <= 0) return null;
    let fmt = null, rate = 0, align = 0, data = null;
    for (let i = 12; i + 8 <= bytes.length;) {
        const size = le32(bytes, i + 4), body = i + 8;
        if (ascii(bytes, i, 'fmt ')) {
            if (fmt || size < 16 || body + size > bytes.length) return null;
            fmt = bytes.slice(body, body + size);
            rate = le32(bytes, body + 4); align = le16(bytes, body + 12);
        } else if (ascii(bytes, i, 'data')) {
            if (!fmt) return null;
            // A streamed file may declare more than it holds; trust what is there.
            data = { at: body, size: Math.min(size, bytes.length - body) };
            break;
        }
        i = body + size + (size & 1);
    }
    if (!fmt || !data || !rate || !align) return null;
    const first = Math.floor(startSeconds * rate), wanted = Math.round(lengthSeconds * rate);
    const available = Math.floor(data.size / align);
    if (first >= available || first + wanted > available + 1) return null; // the song must cover the whole range
    const frames = Math.min(wanted, available - first);
    if (frames / rate < lengthSeconds - MIN_COVERAGE_SECONDS - 1 / rate) return null;
    const pcmBytes = frames * align, fmtPad = fmt.length & 1;
    const out = new Uint8Array(12 + 8 + fmt.length + fmtPad + 8 + pcmBytes);
    const view = new DataView(out.buffer);
    out.set([0x52, 0x49, 0x46, 0x46]); view.setUint32(4, out.length - 8, true); out.set([0x57, 0x41, 0x56, 0x45], 8);
    out.set([0x66, 0x6d, 0x74, 0x20], 12); view.setUint32(16, fmt.length, true); out.set(fmt, 20);
    const dataAt = 20 + fmt.length + fmtPad;
    out.set([0x64, 0x61, 0x74, 0x61], dataAt); view.setUint32(dataAt + 4, pcmBytes, true);
    out.set(bytes.subarray(data.at + first * align, data.at + first * align + pcmBytes), dataAt + 8);
    return out;
}
