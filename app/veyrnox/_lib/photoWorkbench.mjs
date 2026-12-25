// Pure helpers for the local photo workbench: limits, file sniffing, crop geometry and pixel adjustments.
// Nothing here touches the network, and nothing leaves the browser.

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_DECODED_PIXELS = 40_000_000;
export const PREVIEW_LONG_EDGE = 960;
export const EXPORT_LONG_EDGES = { '1k': 1024, '2k': 2048, '4k': 4096 };
export const EXPORT_CHOICES = ['original', '1k', '2k', '4k'];

export const ASPECTS = [
  { id: 'free', ratio: 0 },
  { id: '1:1', ratio: 1 },
  { id: '4:5', ratio: 4 / 5 },
  { id: '3:2', ratio: 3 / 2 },
  { id: '16:9', ratio: 16 / 9 },
  { id: '9:16', ratio: 9 / 16 },
];

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ADJUST_MIN = -100;
export const ADJUST_MAX = 100;

export const DEFAULT_EDIT = Object.freeze({
  aspect: 'free',
  zoom: 1,
  posX: 0.5,
  posY: 0.5,
  rotate: 0,
  mirror: false,
  brightness: 0,
  contrast: 0,
  saturation: 0,
});

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Read the real format from the first bytes; the file name and reported type are not trusted. */
export function sniffImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((byte, index) => bytes[index] === byte)) return 'image/png';
  const ascii = (from, to) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Returns an error code, or '' when the file may be read. */
export function checkFileSize(size) {
  if (!Number.isFinite(size) || size <= 0) return 'empty';
  if (size > MAX_FILE_BYTES) return 'tooBig';
  return '';
}

/** Returns an error code, or '' when the decoded size is allowed. */
export function checkDecodedSize(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return 'unreadable';
  if (width * height > MAX_DECODED_PIXELS) return 'tooManyPixels';
  return '';
}

export function normalizeEdit(edit) {
  const aspect = ASPECTS.some((entry) => entry.id === edit.aspect) ? edit.aspect : 'free';
  const adjust = (value) => Math.round(clamp(Number(value) || 0, ADJUST_MIN, ADJUST_MAX));
  return {
    aspect,
    zoom: clamp(Number(edit.zoom) || 1, ZOOM_MIN, ZOOM_MAX),
    posX: clamp(Number.isFinite(edit.posX) ? edit.posX : 0.5, 0, 1),
    posY: clamp(Number.isFinite(edit.posY) ? edit.posY : 0.5, 0, 1),
    rotate: ((Math.round((Number(edit.rotate) || 0) / 90) * 90) % 360 + 360) % 360,
    mirror: edit.mirror === true,
    brightness: adjust(edit.brightness),
    contrast: adjust(edit.contrast),
    saturation: adjust(edit.saturation),
  };
}

export function isDefaultEdit(edit) {
  return Object.keys(DEFAULT_EDIT).every((key) => edit[key] === DEFAULT_EDIT[key]);
}

/**
 * The crop box in the rotated picture, in source pixels.
 * `rotatedWidth/Height` are the picture's size after the quarter turns.
 */
export function cropRect(rotatedWidth, rotatedHeight, edit) {
  const { ratio } = ASPECTS.find((entry) => entry.id === edit.aspect) || ASPECTS[0];
  let baseWidth = rotatedWidth;
  let baseHeight = rotatedHeight;
  if (ratio > 0) {
    baseWidth = Math.min(rotatedWidth, rotatedHeight * ratio);
    baseHeight = baseWidth / ratio;
  }
  const width = Math.max(1, Math.round(baseWidth / edit.zoom));
  const height = Math.max(1, Math.round(baseHeight / edit.zoom));
  return {
    x: Math.round((rotatedWidth - width) * edit.posX),
    y: Math.round((rotatedHeight - height) * edit.posY),
    width,
    height,
  };
}

export function rotatedSize(width, height, rotate) {
  return rotate % 180 === 0 ? { width, height } : { width: height, height: width };
}

/** Exact output size. A long-edge choice makes the longer side that many pixels, the other side follows the crop. */
export function outputSize(crop, choice) {
  const longEdge = EXPORT_LONG_EDGES[choice];
  if (!longEdge) return { width: crop.width, height: crop.height };
  const scale = longEdge / Math.max(crop.width, crop.height);
  return {
    width: crop.width >= crop.height ? longEdge : Math.max(1, Math.round(crop.width * scale)),
    height: crop.height > crop.width ? longEdge : Math.max(1, Math.round(crop.height * scale)),
  };
}

/** The same crop, scaled so the longer side fits the on-screen preview. Never enlarges. */
export function previewSize(crop) {
  const scale = Math.min(1, PREVIEW_LONG_EDGE / Math.max(crop.width, crop.height));
  return {
    width: Math.max(1, Math.round(crop.width * scale)),
    height: Math.max(1, Math.round(crop.height * scale)),
  };
}

/** Value for CSS/canvas `filter`; each slider runs -100..100 around the neutral 100%. */
export function filterString(edit) {
  const factor = (value) => (100 + value) / 100;
  return [['brightness',edit.brightness],['contrast',edit.contrast],['saturate',edit.saturation]]
    .map(([name,value]) => name + '(' + factor(value) + ')').join(' ');
}

/** For browsers whose canvas has no `filter`: the same three adjustments on raw RGBA bytes. Returns a new array. */
export function adjustPixels(data, edit) {
  const brightness = (100 + edit.brightness) / 100;
  const contrast = (100 + edit.contrast) / 100;
  const saturation = (100 + edit.saturation) / 100;
  const out = new Uint8ClampedArray(data.length);
  for (let index = 0; index < data.length; index += 4) {
    const red = data[index] * brightness;
    const green = data[index + 1] * brightness;
    const blue = data[index + 2] * brightness;
    const grey = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    out[index] = (grey + (red - grey) * saturation - 127.5) * contrast + 127.5;
    out[index + 1] = (grey + (green - grey) * saturation - 127.5) * contrast + 127.5;
    out[index + 2] = (grey + (blue - grey) * saturation - 127.5) * contrast + 127.5;
    out[index + 3] = data[index + 3];
  }
  return out;
}

/** Download name: the original base name, a size tag, always .png. */
export function exportFileName(name, size) {
  const base = String(name || 'photo').replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'photo';
  return [base, 'veyrnox', size.width + 'x' + size.height].join('-') + '.png';
}
