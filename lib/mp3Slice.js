// Cuts a time range out of an MP3 on frame boundaries, with no decoder. The music video's lip sync
// pass needs the exact song segment as its audio (the joined video's own audio came out silent, ADR-0381).
// MPEG audio layer III only; anything else returns null so the caller can choose a fallback.

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** One frame header at `at`: its byte length and duration in samples, or null when it is not a layer III frame. */
function frameAt(bytes, at) {
    if (at + 4 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return null;
    const version = (bytes[at + 1] >> 3) & 3, layer = (bytes[at + 1] >> 1) & 3;
    const bitrateIndex = bytes[at + 2] >> 4, rateIndex = (bytes[at + 2] >> 2) & 3;
    if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
    const rate = RATES[version][rateIndex];
    const bitrate = (version === 3 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex] * 1000;
    const samples = version === 3 ? 1152 : 576;
    const length = Math.floor((samples / 8) * bitrate / rate) + ((bytes[at + 2] >> 1) & 1);
    return at + length <= bytes.length ? { length, samples, rate } : null;
}

function audioStart(bytes) {
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
        return 10 + size + ((bytes[5] & 0x10) ? 10 : 0);
    }
    return 0;
}

/** A Xing/Info/VBRI header frame carries the player's seek table, not sound. */
function isInfoFrame(bytes, at, length) {
    const text = String.fromCharCode(...bytes.subarray(at + 4, Math.min(at + length, at + 4 + 64)));
    return /Xing|Info|VBRI/.test(text);
}

/**
 * The frames covering [startSeconds, startSeconds + lengthSeconds), as new MP3 bytes, or null.
 * Null: not layer III audio, a broken frame before the end of the range, or a song too short to cover the range.
 */
export function sliceMp3(bytes, startSeconds, lengthSeconds) {
    if (!(bytes instanceof Uint8Array) || !Number.isFinite(startSeconds) || !Number.isFinite(lengthSeconds)
        || startSeconds < 0 || lengthSeconds <= 0) return null;
    let at = audioStart(bytes), index = 0, rate = 0, samples = 0, first = -1, firstAt = 0, last = -1, lastEnd = 0;
    let info = true, wantFirst = -1, wantLast = -1;
    while (at < bytes.length) {
        const f = frameAt(bytes, at);
        if (!f) break; // A trailing tag or a broken header ends the audio.
        if (info) { info = false; if (isInfoFrame(bytes, at, f.length)) { at += f.length; continue; } }
        if (!rate) {
            rate = f.rate; samples = f.samples;
            wantFirst = Math.floor(startSeconds * rate / samples);
            wantLast = wantFirst + Math.ceil(lengthSeconds * rate / samples) - 1;
        } else if (f.rate !== rate || f.samples !== samples) return null; // A format change mid-stream is not a song.
        if (index === wantFirst) { first = index; firstAt = at; }
        if (first >= 0 && index <= wantLast) { last = index; lastEnd = at + f.length; }
        index++;
        if (index > wantLast) break;
        at += f.length;
    }
    if (first < 0 || last < first) return null;
    // Reaching the end of the range is required: a damaged header partway through must not become a short clip.
    // One frame of slack covers the rounding between the song's recorded length and its whole frames.
    const covered = (last - first + 1) * samples / rate;
    if (covered < lengthSeconds - samples / rate) return null;
    return bytes.slice(firstAt, lastEnd);
}
