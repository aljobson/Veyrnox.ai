/**
 * The movie box of an MP4, cut down to what was checked.
 *
 * A demuxer opens boxes that a separate check does not know about, and it trusts the counts in them, so a few changed
 * bytes can cost it unbounded memory or time. This returns a copy in which every box that is not listed here is renamed
 * `free`, which readers skip. Sizes and offsets stay as they were, so media positions still hold. A reader that is given
 * only this copy cannot see anything that was not checked.
 */
const MAX_BOXES = 256, MAX_SAMPLES = 60000, MAX_EDITS = 16, MAX_DESCRIPTION_BYTES = 4096, AVC_CONFIG_BYTES = 7;
/** For each sample a reader walks as many as its chunk is said to hold, there or not. This allows the longest film (36,000 pictures) as one chunk. */
const MAX_CHUNK_STEPS = 1.5e9;
const FREE = [0x66, 0x72, 0x65, 0x65];
const PICTURE = ['avcC', 'colr', 'pasp', 'btrt'];
/** Every box a reader may see, by the box that holds it. Each may be there once, except a track. */
const LISTED = {
    moov: ['mvhd', 'trak'], trak: ['tkhd', 'edts', 'mdia'], edts: ['elst'], mdia: ['mdhd', 'hdlr', 'minf'], minf: ['stbl'],
    stbl: ['stsd', 'stts', 'ctts', 'stsz', 'stsc', 'stco', 'co64', 'stss'],
    avc1: PICTURE, avc3: PICTURE, mp4a: ['esds', 'wave', 'btrt'], wave: ['esds'],
};
const FRAGMENTED = new Set(['mvex', 'moof']);

/**
 * `movie` is the whole movie box, header included. Gives the copy and how many picture and sound tracks are in it, or null
 * when the file must be refused. A reader that finds another number of tracks has dropped one that nobody checked.
 */
export function checkedMovie(movie, fileSize) {
    const bytes = movie.slice(), view = new DataView(bytes.buffer);
    const name = at => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const hide = at => bytes.set(FREE, at + 4);
    let boxes = 0, chunkSteps = 0, tracks = 0;

    /** The listed boxes in one box, as [content start, end] by name; tracks as a list with their own start. */
    function open(parent, [start, end]) {
        const found = { tracks: [] };
        for (let at = start; end - at >= 8;) {
            const length = view.getUint32(at), type = name(at + 4);
            if (++boxes > MAX_BOXES || length < 8 || at + length > end || FRAGMENTED.has(type)) return null;
            if (!LISTED[parent].includes(type)) hide(at);
            else if (type === 'trak') found.tracks.push({ at, span: [at + 8, at + length] });
            else if (found[type]) return null;
            else found[type] = [at + 8, at + length];
            at += length;
        }
        return found;
    }
    /** How many rows of `width` bytes a table says it has, or null when that is too many or more than it holds. */
    function rows(table, width, most = MAX_SAMPLES) {
        if (!table || table[1] - table[0] < 8) return null;
        const count = view.getUint32(table[0] + 4);
        return count <= most && table[0] + 8 + count * width <= table[1] ? count : null;
    }
    const cell = (table, row, width, column = 0) => view.getUint32(table[0] + 8 + row * width + column);

    /** How many samples a timing table covers. A reader makes up samples for any beyond those that have a size. */
    function timed(table) {
        const runs = rows(table, 8); let samples = 0;
        for (let n = 0; n < (runs ?? 0); n++) samples += cell(table, n, 8);
        return runs === null ? NaN : samples;
    }
    /** Every sample is inside the file, by the same chunk arithmetic a reader uses. */
    function samplesFit({ stsz, stsc, stco, co64 }) {
        const wide = Boolean(co64), places = stco ?? co64, chunks = rows(places, wide ? 8 : 4), runs = rows(stsc, 12);
        if (stco && co64 || !chunks || !runs || !stsz || stsz[1] - stsz[0] < 12) return false;
        const fixed = view.getUint32(stsz[0] + 4), samples = view.getUint32(stsz[0] + 8);
        if (!samples || samples > MAX_SAMPLES || !fixed && stsz[0] + 12 + samples * 4 > stsz[1]) return false;
        for (let run = 0; run < runs; run++) {
            const first = cell(stsc, run, 12), perChunk = cell(stsc, run, 12, 4);
            if (first > chunks || (run ? first <= cell(stsc, run - 1, 12) : first !== 1) || !perChunk || perChunk > samples) return false;
        }
        let sample = 0, total = 0;
        for (let chunk = 1, run = 0; chunk <= chunks && sample < samples; chunk++) {
            if (run + 1 < runs && cell(stsc, run + 1, 12) === chunk) run++;
            const from = sample; let end = wide ? Number(view.getBigUint64(places[0] + chunk * 8)) : cell(places, chunk - 1, 4);
            for (let left = cell(stsc, run, 12, 4); left && sample < samples; left--, sample++) {
                const length = fixed || view.getUint32(stsz[0] + 12 + sample * 4);
                end += length; total += length;
            }
            chunkSteps += (sample - from) * cell(stsc, run, 12, 4);
            if (end > fileSize || chunkSteps > MAX_CHUNK_STEPS) return false;
        }
        return sample === samples && total <= fileSize;
    }
    /** One H.264 or AAC description. What a reader skips before the boxes in it depends on the kind of track. */
    function descriptionFits(table, isVideo) {
        if (!table || table[1] - table[0] < 24 || view.getUint32(table[0] + 4) !== 1) return false;
        const at = table[0] + 8, end = at + view.getUint32(at), type = name(at + 4);
        if (end > table[1] || end - at > MAX_DESCRIPTION_BYTES || !(isVideo ? ['avc1', 'avc3'] : ['mp4a']).includes(type)) return false;
        const version = bytes[table[0]] === 0 ? view.getUint16(at + 16) : 0;
        const inner = at + (isVideo ? 86 : 36 + (version === 1 ? 16 : version === 2 ? 36 : 0));
        const parts = inner <= end && open(type, [inner, end]);
        // Without its configuration a reader looks for one in the picture data, which nothing here has checked.
        if (isVideo && !(parts?.avcC && parts.avcC[1] - parts.avcC[0] >= AVC_CONFIG_BYTES)) return false;
        return Boolean(parts) && (!parts.wave || open('wave', parts.wave) !== null);
    }
    function trackFits({ at, span }) {
        const track = open('trak', span), media = track?.mdia && open('mdia', track.mdia);
        if (!media) return false;
        const kind = media.hdlr && media.hdlr[1] - media.hdlr[0] >= 12 ? name(media.hdlr[0] + 8) : '';
        // Time codes and the like are neither picture nor sound, and readers leave them out too.
        if (kind !== 'vide' && kind !== 'soun') { hide(at); return true; }
        tracks++;
        const edits = track.edts && open('edts', track.edts);
        if (track.edts && (!edits || edits.elst && rows(edits.elst, 12, MAX_EDITS) === null)) return false;
        const info = media.minf && open('minf', media.minf), tables = info?.stbl && open('stbl', info.stbl);
        if (!tables || !descriptionFits(tables.stsd, kind === 'vide') || !samplesFit(tables)) return false;
        const samples = view.getUint32(tables.stsz[0] + 8);
        return timed(tables.stts) === samples && (!tables.ctts || timed(tables.ctts) <= samples) && (!tables.stss || rows(tables.stss, 4) !== null);
    }
    if (bytes.length < 8 || view.getUint32(0) !== bytes.length || name(4) !== 'moov') return null;
    const found = open('moov', [8, bytes.length]);
    return found && found.tracks.every(trackFits) ? { bytes, tracks } : null;
}
