import { sniffType } from './uploadSource.js';
import { uploadPlan } from './uploadInputTypes.mjs';

// A picked file is judged by its first bytes before Create keeps it, so a text
// file named x.png is refused with a reason instead of sitting on the form as a
// broken picture. The gateway still sniffs again after upload (lib/uploadSource.js).
const HEAD_BYTES = 32;
const IMAGE_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
const ascii = (b, at, text) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

/**
 * The media type a file's leading bytes show, including the types Create converts
 * (HEIC, AVIF, GIF, WebM). Null when the bytes are no media type it knows.
 * @param {Uint8Array} bytes
 * @returns {string|null}
 */
export function signatureType(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length >= 12 && ascii(b, 4, 'ftyp')) {
    const brand = String.fromCharCode(...b.slice(8, 12));
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (IMAGE_BRANDS.has(brand)) return 'image/heic';
  }
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return 'image/gif';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return sniffType(b);
}

const kindOf = type => uploadPlan({ type })?.kind || null;

/**
 * Whether a picked file is the kind its name and type claim.
 * @param {Blob & {name?: string}} file
 * @returns {Promise<{ok: true, kind: 'image'|'video'|'audio'} | {ok: false, code: 'unsupported'|'unreadable'}>}
 */
export async function checkPickedFile(file) {
  const claimed = uploadPlan(file)?.kind;
  if (!claimed) return { ok: false, code: 'unsupported' };
  let head;
  try {
    head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
  } catch {
    return { ok: false, code: 'unreadable' };
  }
  const found = kindOf(signatureType(head));
  return found === claimed ? { ok: true, kind: found } : { ok: false, code: 'unreadable' };
}
