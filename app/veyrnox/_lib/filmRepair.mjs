// Local fixed-text removal: fills a selected rectangle by interpolating the
// pixels just outside it, then feathers the fill into the frame. Works on any
// 2D context (OffscreenCanvas or HTMLCanvasElement), synchronous, no retained buffers.

export const REPAIR_DIRECTIONS = ['vertical', 'horizontal'];
export const REPAIR_DEFAULTS = Object.freeze({
  on: false,
  x: 5,
  y: 80,
  width: 90,
  height: 14,
  feather: 30,
  direction: 'vertical',
  blur: 2,
});
export const REPAIR_PRESETS = Object.freeze({
  band: { x: 5, y: 80, width: 90, height: 14, feather: 30, direction: 'vertical', blur: 2 },
  box: { x: 30, y: 40, width: 40, height: 12, feather: 30, direction: 'horizontal', blur: 2 },
});
const MAX_BLUR = 12;

function bounded(raw, fallback, min, max) {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function normalizeRepair(value) {
  const v = value && typeof value === 'object' ? value : {};
  const d = REPAIR_DEFAULTS;
  const x = bounded(v.x, d.x, 0, 99);
  const y = bounded(v.y, d.y, 0, 99);
  return {
    on: v.on === true,
    x,
    y,
    width: bounded(v.width, d.width, 1, 100 - x),
    height: bounded(v.height, d.height, 1, 100 - y),
    feather: bounded(v.feather, d.feather, 0, 100),
    direction: REPAIR_DIRECTIONS.includes(v.direction) ? v.direction : d.direction,
    blur: Math.round(bounded(v.blur, d.blur, 0, MAX_BLUR)),
  };
}

// Box blur of an RGBA buffer, one axis, edge-clamped, sliding window.
function blurAxis(src, w, h, radius, vertical) {
  const out = new Uint8ClampedArray(src.length);
  const lines = vertical ? w : h;
  const len = vertical ? h : w;
  const step = vertical ? w * 4 : 4;
  const lineStep = vertical ? 4 : w * 4;
  const size = radius * 2 + 1;
  for (let line = 0; line < lines; line += 1) {
    const base = line * lineStep;
    for (let c = 0; c < 4; c += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) {
        sum += src[base + Math.min(len - 1, Math.max(0, k)) * step + c];
      }
      for (let i = 0; i < len; i += 1) {
        out[base + i * step + c] = sum / size;
        const add = Math.min(len - 1, i + radius + 1);
        const drop = Math.max(0, i - radius);
        sum += src[base + add * step + c] - src[base + drop * step + c];
      }
    }
  }
  return out;
}

function interpolate(data, gw, gx0, gy0, rect, vertical, width, height) {
  const { x0, y0, w, h } = rect;
  const fill = new Uint8ClampedArray(w * h * 4);
  const at = (px, py) => ((py - gy0) * gw + (px - gx0)) * 4;
  const startEdge = vertical ? y0 : x0;
  const endEdge = vertical ? y0 + h : x0 + w;
  const limit = vertical ? height : width;
  const hasStart = startEdge > 0;
  const hasEnd = endEdge < limit;
  if (!hasStart && !hasEnd) return null;
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const px = x0 + i;
      const py = y0 + j;
      const a = vertical ? at(px, y0 - 1) : at(x0 - 1, py);
      const b = vertical ? at(px, y0 + h) : at(x0 + w, py);
      const t = vertical ? (j + 0.5) / h : (i + 0.5) / w;
      const o = (j * w + i) * 4;
      for (let c = 0; c < 4; c += 1) {
        if (hasStart && hasEnd) fill[o + c] = data[a + c] * (1 - t) + data[b + c] * t;
        else fill[o + c] = data[(hasStart ? a : b) + c];
      }
    }
  }
  return fill;
}

function edgeWeight(i, j, w, h, featherPx) {
  if (featherPx <= 0) return 1;
  const d = Math.min(i + 0.5, w - i - 0.5, j + 0.5, h - j - 0.5);
  const t = Math.min(1, d / featherPx);
  return t * t * (3 - 2 * t);
}

export function createRepairPass(value) {
  const cfg = normalizeRepair(value);
  if (!cfg.on) return null;
  const vertical = cfg.direction === 'vertical';
  return function repair(ctx, width, height) {
    const x0 = Math.min(width - 1, Math.round((cfg.x / 100) * width));
    const y0 = Math.min(height - 1, Math.round((cfg.y / 100) * height));
    const w = Math.min(width - x0, Math.max(1, Math.round((cfg.width / 100) * width)));
    const h = Math.min(height - y0, Math.max(1, Math.round((cfg.height / 100) * height)));
    if (w < 1 || h < 1) return;
    // Read the box plus a one pixel ring of the pixels that feed the fill.
    const gx0 = Math.max(0, x0 - 1);
    const gy0 = Math.max(0, y0 - 1);
    const gw = Math.min(width, x0 + w + 1) - gx0;
    const gh = Math.min(height, y0 + h + 1) - gy0;
    const image = ctx.getImageData(gx0, gy0, gw, gh);
    const rect = { x0, y0, w, h };
    let fill = interpolate(image.data, gw, gx0, gy0, rect, vertical, width, height);
    if (!fill) return;
    if (cfg.blur > 0) {
      fill = blurAxis(blurAxis(fill, w, h, cfg.blur, false), w, h, cfg.blur, true);
    }
    const featherPx = (cfg.feather / 100) * (Math.min(w, h) / 2);
    for (let j = 0; j < h; j += 1) {
      for (let i = 0; i < w; i += 1) {
        const weight = edgeWeight(i, j, w, h, featherPx);
        const src = ((y0 + j - gy0) * gw + (x0 + i - gx0)) * 4;
        const f = (j * w + i) * 4;
        for (let c = 0; c < 3; c += 1) {
          image.data[src + c] = image.data[src + c] * (1 - weight) + fill[f + c] * weight;
        }
      }
    }
    ctx.putImageData(image, gx0, gy0);
  };
}
