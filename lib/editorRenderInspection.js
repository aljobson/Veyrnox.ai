import { Input, CustomSource, MP4, EncodedPacketSink } from 'mediabunny';
import { mp4Info } from './mediaLength.js';
import { checkedMovie } from './mp4CheckedMovie.js';
import { sniffType } from './uploadSource.js';
export const EDITOR_RENDER_MAX_BYTES = 25 * 1024 * 1024;
/** A phone export can be far larger than a Worker can hold, so above EDITOR_RENDER_MAX_BYTES it is only read in parts. */
export const EDITOR_LIBRARY_MAX_BYTES = 500 * 1024 * 1024;
const MOVIE_MAX_BYTES = 4 * 1024 * 1024, TOP_LEVEL_BOXES = 32;
/** What checking a large file may read: the uploader writes the lengths in it, so they never decide how much is held. */
const ONE_READ_BYTES = 8 * 1024 * 1024, ALL_READS_BYTES = 32 * 1024 * 1024;
const RATES = [24, 25, 30, 50, 60];
const FIRST_PICTURE_UNITS = 64, KEY_PICTURE_UNIT = 5;

/** Where the one movie box is, from the top-level headers alone. Fragments are refused. */
async function movieSpan(read, size) {
    let movie = null, count = 0;
    for (let at = 0; at < size;) {
        if (++count > TOP_LEVEL_BOXES || at + 8 > size) return null;
        const head = await read(at, Math.min(at + 16, size) - 1), view = new DataView(head.buffer, head.byteOffset, head.byteLength);
        let length = view.getUint32(0), header = 8;
        if (length === 1) { if (head.byteLength < 16) return null; length = Number(view.getBigUint64(8)); header = 16; }
        if (length === 0) length = size - at;
        if (!Number.isSafeInteger(length) || length < header || at + length > size) return null;
        const type = String.fromCharCode(...head.subarray(4, 8));
        if (type === 'moof') return null;
        if (type === 'moov') { if (movie || length > MOVIE_MAX_BYTES) return null; movie = [at, at + length - 1]; }
        at += length;
    }
    return movie;
}

/** The file with its movie box replaced by the checked copy, the only view of it that the parsers below are given, and its track count. */
async function checkedView(read, size) {
    if (sniffType(await read(0, 15)) !== 'video/mp4') return null;
    const span = await movieSpan(read, size), movie = span && checkedMovie(await read(...span), size);
    if (!movie) return null;
    const [first, last] = span, { bytes: clean, tracks } = movie;
    return { tracks, read: async (start, end) => {
        if (start >= first && end <= last) return clean.subarray(start - first, end - first + 1);
        const bytes = await read(start, end);
        if (end < first || start > last) return bytes;
        const mixed = bytes.slice(), from = Math.max(start, first), to = Math.min(end, last);
        mixed.set(clean.subarray(from - first, to - first + 1), from - start);
        return mixed;
    } };
}

/** Format/packet inspection, not decoding, malware scanning or moderation. */
export async function inspectEditorRender(bytes, { maxBytes = EDITOR_RENDER_MAX_BYTES } = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 16 || bytes.length > maxBytes) return null;
    return measure(async (start, end) => bytes.subarray(start, end + 1), bytes.length);
}

/**
 * The same answer for a file too large to hold. `readPart` returns the bytes from start to end, both included. The caller has
 * already hashed every byte.
 */
export async function inspectLargeEditorRender(readPart, size) {
    if (!Number.isSafeInteger(size) || size < 16 || size > EDITOR_LIBRARY_MAX_BYTES) return null;
    let left = ALL_READS_BYTES;
    return measure(async (start, end) => {
        const length = end - start + 1; left -= length;
        if (!(length > 0) || length > ONE_READ_BYTES || left < 0) throw new Error('read_limit');
        return readPart(start, end);
    }, size);
}

/**
 * Whether the first sample holds a picture that can be shown on its own. Only the length and type of a few units are read:
 * the demuxer's own check copies what is in them, and the uploader decides how much that is.
 */
function startsWithKeyPicture(sample, configuration) {
    const width = (configuration[4] & 3) + 1;
    for (let at = 0, units = 0; at + width < sample.length && units < FIRST_PICTURE_UNITS; units++) {
        let length = 0;
        for (let n = 0; n < width; n++) length = length * 256 + sample[at + n];
        at += width;
        if (!length || at + length > sample.length) return false;
        if ((sample[at] & 31) === KEY_PICTURE_UNIT) return true;
        at += length;
    }
    return false;
}

/** Packets are measured from the index, which was checked to lie inside the file. Only the first picture is read. */
async function measure(file, size) {
    let input = null;
    try {
        const view = await checkedView(file, size), read = view?.read, info = view && await mp4Info(read, size);
        if (!info || !(info.seconds > 0 && info.seconds <= 600.1)
            || !Number.isInteger(info.width) || !Number.isInteger(info.height) || info.width < 1 || info.height < 1 || Math.max(info.width, info.height) > 4096) return null;
        input = new Input({ source: new CustomSource({ getSize: () => size, read: (start, end) => read(start, end - 1) }), formats: [MP4] });
        const tracks = await input.getTracks(), video = tracks.filter(t => t.type === 'video'), audio = tracks.filter(t => t.type === 'audio');
        if (video.length !== 1 || audio.length > 1 || tracks.length !== view.tracks) return null;
        const track = video[0], config = await track.getDecoderConfig();
        if (await track.getCodec() !== 'avc' || config?.codedWidth !== info.width || config?.codedHeight !== info.height
            || await track.getDisplayWidth() !== info.width || await track.getDisplayHeight() !== info.height) return null;
        const packets = [], sink = new EncodedPacketSink(track);
        if (!startsWithKeyPicture((await sink.getFirstPacket()).data, config.description)) return null;
        for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
            if (packets.length >= 36000 || !packet.byteLength || !Number.isFinite(packet.timestamp) || !(packet.duration > 0 && packet.duration <= 1 / 24 + 0.0001)) return null;
            packets.push({ at: packet.timestamp, duration: packet.duration });
        }
        packets.sort((a, b) => a.at - b.at);
        if (!packets.length || Math.abs(packets[0].at) > 0.0001) return null;
        const rate = RATES.find(n => packets.every((p, i) => Math.abs(p.at - i / n) < 0.0001 && (i === packets.length - 1 ? p.duration <= 1 / n + 0.0001 : Math.abs(p.duration - 1 / n) < 0.0001)));
        if (!rate) return null;
        const seconds = packets.at(-1).at + packets.at(-1).duration;
        if (!(seconds > 0 && seconds <= 600) || Math.abs(info.seconds - seconds) > 0.1) return null;
        if (audio.length) {
            if (await audio[0].getCodec() !== 'aac') return null;
            let count = 0;
            for await (const packet of new EncodedPacketSink(audio[0]).packets(undefined, undefined, { metadataOnly: true })) {
                if (++count > 60000 || !packet.byteLength || !Number.isFinite(packet.timestamp) || !(packet.duration > 0)
                    || packet.timestamp < -0.1 || packet.timestamp + packet.duration > seconds + 0.1) return null;
            }
            if (!count) return null;
        }
        return { width: info.width, height: info.height, seconds, frame_rate: rate };
    } catch { return null; }
    finally { input?.dispose(); }
}
