const tag = name => ((name.charCodeAt(0) << 24) | (name.charCodeAt(1) << 16) | (name.charCodeAt(2) << 8) | name.charCodeAt(3)) >>> 0;

// Read only direct children of the requested type. Ignore unrelated payloads
// (including byte strings that resemble a timing table inside a free box).
function* children(parent, type) {
    if (!parent) return;
    const wanted = tag(type);
    for (let at = 0; at + 8 <= parent.byteLength;) {
        const size = parent.getUint32(at);
        const header = size === 1 ? 16 : 8;
        if (at + header > parent.byteLength) return;
        const length = size === 1 ? Number(parent.getBigUint64(at + 8)) : size || parent.byteLength - at;
        if (length < header || length > parent.byteLength - at) return;
        if (parent.getUint32(at + 4) === wanted) {
            yield new DataView(parent.buffer, parent.byteOffset + at + header, length - header);
        }
        at += length;
    }
}
const child = (parent, type) => children(parent, type).next().value;

// Called only after mp4Info proves one enabled visual track, matching sample
// counts and unambiguous presentation timing. Its conservative seconds and
// visual coverage remain authoritative. Neither is the FPS denominator.
export function seedance25FrameRate(movie) {
    const file = new DataView(movie.buffer, movie.byteOffset, movie.byteLength);
    const moov = child(file, 'moov');
    for (const track of children(moov, 'trak')) {
        const media = child(track, 'mdia');
        const handler = child(media, 'hdlr');
        if (!handler || handler.byteLength < 12 || handler.getUint32(8) !== tag('vide')) continue;
        const header = child(media, 'mdhd');
        const table = child(child(media, 'minf'), 'stbl');
        const timing = child(table, 'stts');
        if (!header || !header.byteLength || !timing || timing.byteLength < 8) return null;
        const offset = header.getUint8(0) === 1 ? 20 : 12;
        if (offset + 4 > header.byteLength || timing.byteLength !== 8 + 8 * timing.getUint32(4)) return null;
        const scale = header.getUint32(offset);
        let samples = 0, ticks = 0;
        for (let at = 8; at < timing.byteLength; at += 8) {
            const count = timing.getUint32(at);
            samples += count;
            ticks += count * timing.getUint32(at + 4);
        }
        return scale && samples && ticks && Number.isSafeInteger(ticks) ? samples * scale / ticks : null;
    }
    return null;
}
