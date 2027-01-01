// Oddling pictures as bytes on the phone: downloaded once into the cache, then read from there. Used by the moving cast
// portrait and by the live preview of the builder.
import { Directory, File, Paths } from 'expo-file-system';
import { STAGE_DIR, STAGE_LAYERS } from '../../../../app/veyrnox/_lib/oddlingStageLayers.js';
import { findOddling, PORTRAIT_HOST, portraitUrl } from './oddlings';
import { isWebp, PORTRAIT_BYTES_MAX } from './oddlingsPuppet';

const folder = () => new Directory(Paths.cache, 'veyrnox-oddlings');

async function cachedWebp(name: string, url: string): Promise<Uint8Array | null> {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, name);
    if (!file.exists) {
        try { await File.downloadFileAsync(url, file, { idempotent: true }); }
        catch (error) { if (file.exists) file.delete(); throw error; } // Android leaves the part it got
    }
    if (file.size > PORTRAIT_BYTES_MAX) { file.delete(); return null; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isWebp(bytes)) return bytes;
    // A half-written or wrong file is removed so the next try starts clean.
    if (file.exists) file.delete();
    return null;
}

export async function portraitBytesFor(id: string): Promise<Uint8Array | null> {
    return findOddling(id) ? cachedWebp(`portrait-${id}.webp`, portraitUrl(id)) : null;
}

/** One layer of the live preview. The file name carries the art version, so new pictures never meet old positions. */
export async function stageLayerBytes(id: string): Promise<Uint8Array | null> {
    if (!Object.hasOwn(STAGE_LAYERS, id)) return null;
    const path = `${STAGE_DIR}${id}.webp`;
    return cachedWebp(path.replace('/oddlings/', '').replace(/\//g, '-'), `${PORTRAIT_HOST}${path}`);
}
