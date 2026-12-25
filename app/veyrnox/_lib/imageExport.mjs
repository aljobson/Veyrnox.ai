// Local finished-image export: bounded fetch, verified decode and a PNG resize. Nothing here leaves the browser.
import { EXPORT_LONG_EDGES, MAX_FILE_BYTES, checkDecodedSize, sniffImageType } from './photoWorkbench.mjs';

export const EXPORT_SIZES = Object.keys(EXPORT_LONG_EDGES);
const FETCH_TIMEOUT_MS = 60_000;
const SNIFF_BYTES = 16;

const fail = (code) => Object.assign(new Error(code), { code });

/** Output size with the longest side at `longEdge`, keeping the aspect ratio. */
export function exportSize(width, height, longEdge) {
  const scale = longEdge / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function readBounded(response, signal) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FILE_BYTES) throw fail('tooBig');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  signal.throwIfAborted();
  if (!size) throw fail('invalid');
  return chunks;
}

/** Fetch one signed image over HTTPS without cookies or referrer, and return a verified decoded bitmap. */
export async function loadVerifiedBitmap(url, signal) {
  if (new URL(url).protocol !== 'https:') throw fail('invalid');
  signal.throwIfAborted();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
    if (!response.ok || !response.body) { await response.body?.cancel(); throw fail('failed'); }
    if (Number(response.headers.get('content-length')) > MAX_FILE_BYTES) { await response.body.cancel(); throw fail('tooBig'); }
    const chunks = await readBounded(response, controller.signal);
    const head = new Uint8Array(await new Blob(chunks).slice(0, SNIFF_BYTES).arrayBuffer());
    const type = sniffImageType(head);
    if (!type) throw fail('invalid');
    const bitmap = await createImageBitmap(new Blob(chunks, { type }), { imageOrientation: 'from-image' }).catch(() => { throw fail('invalid'); });
    const problem = checkDecodedSize(bitmap.width, bitmap.height);
    if (problem) { bitmap.close(); throw fail(problem); }
    return bitmap;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

/** Draw the bitmap at the target size and encode it as PNG. */
export async function renderPng(bitmap, { width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw fail('failed');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw fail('failed');
  return blob;
}
