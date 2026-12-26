// Finishing picture pass: edge-aware denoise, tone, relight and sharpen on one canvas frame.
// Works on any 2D context with getImageData/putImageData (HTML canvas or OffscreenCanvas).
// The frame is processed in horizontal bands so memory stays bounded at any resolution.

const BAND_PIXELS = 1 << 20;
const MARGIN = 4;
const GAMMA = 2.2;
const DENOISE_MAX_BLEND = 0.9;
const DENOISE_EDGE_BASE = 10;
const DENOISE_EDGE_RANGE = 40;
const DENOISE_WIDE_RADIUS_FROM = 0.5;
const SHARPEN_GAIN = 1.5;
const SHARPEN_CORING = 2;
const RELIGHT_STRENGTH = 0.5;

const luma = (r,g,b) => 0.2126*r + 0.7152*g + 0.0722*b;

// Mean colour per Rec. 709 luma bin. Interpolate absent levels rather
// than substituting black for a colour missing from the reference.
export function makePalette(rgba) {
  const sums = new Float64Array(256 * 3);
  const weights = new Float64Array(256);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const alpha = rgba[i+3] / 255;
    if (!alpha) continue;
    const bin = Math.round(luma(rgba[i], rgba[i+1], rgba[i+2]));
    weights[bin] += alpha;
    for (let c = 0; c < 3; c++) sums[bin*3+c] += alpha * rgba[i+c];
  }
  const known = [];
  for (let bin = 0; bin < 256; bin++) if (weights[bin]) known.push(bin);
  const mean = (bin,c) => sums[bin*3+c] / weights[bin];
  let next = 0;
  return Array.from({ length:256 }, (_, bin) => {
    if (!known.length) return [bin,bin,bin];
    while (next < known.length && known[next] < bin) next++;
    const lo = known[next-1] ?? known[0];
    const hi = known[next] ?? lo;
    const t = hi === lo ? 0 : (bin-lo) / (hi-lo);
    return [0,1,2].map(c => Math.round(mean(lo,c)*(1-t) + mean(hi,c)*t));
  });
}

export function createLookPass(reference, percent) {
  const palette = makePalette(reference);
  const strength = Math.max(0, Math.min(1, percent / 100));
  // Smooth chroma across neighbouring tones without flattening shadows,
  // highlights or textures. One shared table prevents frame-to-frame flicker.
  const table = new Float32Array(3 * 256);
  for (let bin = 0; bin < 256; bin++) {
    const colours = palette.slice(Math.max(0, bin-5), bin+6);
    for (const rgb of colours) {
      const y = luma(...rgb);
      for (let c = 0; c < 3; c++) table[bin*3+c] += (rgb[c]-y) / colours.length;
    }
  }
  const swatchCount = 8;
  const swatches = Array.from({ length: swatchCount }, (_, i) => {
    const midpoint = Math.floor((i + 0.5) * palette.length / swatchCount);
    return 'rgb(' + palette[midpoint].join(' ') + ')';
  });
  function paint(ctx,width,height) {
    const rows = Math.max(1, Math.floor(BAND_PIXELS / width));
    for (let top = 0; top < height; top += rows) {
      const image = ctx.getImageData(0, top, width, Math.min(rows, height-top));
      const data = image.data;
      for (let i = 0; i < data.length; i += 4) {
        const y = luma(data[i], data[i+1], data[i+2]);
        const base = Math.round(y)*3;
        for (let c = 0; c < 3; c++) {
          const value = data[i+c];
          data[i+c] = value + strength * (y + table[base+c] - value);
        }
      }
      ctx.putImageData(image, 0, top);
    }
  }
  return { paint, swatches };
}

export const PICTURE_DEFAULT_ANGLE = 315;
export const PICTURE_LIMITS = {
  denoise: [0, 100],
  exposure: [-100, 100],
  contrast: [-100, 100],
  saturation: [-100, 100],
  sharpness: [0, 100],
  relight: [0, 100],
  relightAngle: [0, 360],
};

function amount(value, key) {
  const [min, max] = PICTURE_LIMITS[key];
  const n = Number(value[key]);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : 0;
}

function readAngle(value) {
  const n = Number(value.relightAngle);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : PICTURE_DEFAULT_ANGLE;
}

function buildToneTable(exposure, contrast) {
  if (!exposure && !contrast) return null;
  const gain = 2 ** (exposure / 100);
  const slope = contrast < 0 ? 1 + contrast / 200 : 1 + contrast / 100;
  const table = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) {
    const lit = ((i / 255) ** GAMMA * gain) ** (1 / GAMMA);
    table[i] = ((lit - 0.5) * slope + 0.5) * 255;
  }
  return table;
}

function buildPlan(value) {
  const denoise = amount(value, 'denoise') / 100;
  const sharpen = amount(value, 'sharpness') / 100;
  const saturation = amount(value, 'saturation');
  const relight = amount(value, 'relight');
  const table = buildToneTable(amount(value, 'exposure'), amount(value, 'contrast'));
  if (!denoise && !sharpen && !saturation && !relight && !table) return null;
  const radians = (readAngle(value) * Math.PI) / 180;
  return {
    denoise,
    sharpen,
    table,
    saturation: 1 + saturation / 100,
    relight: (relight / 100) * RELIGHT_STRENGTH,
    lx: Math.sin(radians),
    ly: -Math.cos(radians),
  };
}

// Separable box blur on RGB only, edges clamped. `dst` and `tmp` must hold width*rows*4.
function boxBlur(src, dst, tmp, width, rows, radius) {
  const span = 2 * radius + 1;
  const stride = width * 4;
  for (let y = 0; y < rows; y += 1) {
    const row = y * stride;
    for (let c = 0; c < 3; c += 1) {
      let sum = 0;
      for (let i = -radius; i <= radius; i += 1) {
        sum += src[row + Math.min(width - 1, Math.max(0, i)) * 4 + c];
      }
      for (let x = 0; x < width; x += 1) {
        tmp[row + x * 4 + c] = sum / span;
        sum += src[row + Math.min(width - 1, x + radius + 1) * 4 + c]
          - src[row + Math.max(0, x - radius) * 4 + c];
      }
    }
  }
  for (let x = 0; x < width; x += 1) {
    for (let c = 0; c < 3; c += 1) {
      const col = x * 4 + c;
      let sum = 0;
      for (let i = -radius; i <= radius; i += 1) {
        sum += tmp[Math.min(rows - 1, Math.max(0, i)) * stride + col];
      }
      for (let y = 0; y < rows; y += 1) {
        dst[y * stride + col] = sum / span;
        sum += tmp[Math.min(rows - 1, y + radius + 1) * stride + col]
          - tmp[Math.max(0, y - radius) * stride + col];
      }
    }
  }
}

// Blend toward a small blur, less so where the pixel differs strongly from it (edges, detail).
function denoiseBand(data, width, rows, strength, work) {
  const radius = strength > DENOISE_WIDE_RADIUS_FROM ? 2 : 1;
  const { blur, tmp } = work;
  boxBlur(data, blur, tmp, width, rows, radius);
  const edge = DENOISE_EDGE_BASE + DENOISE_EDGE_RANGE * strength;
  const blend = strength * DENOISE_MAX_BLEND;
  const end = width * rows * 4;
  for (let i = 0; i < end; i += 4) {
    const dr = blur[i] - data[i];
    const dg = blur[i + 1] - data[i + 1];
    const db = blur[i + 2] - data[i + 2];
    const diff = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
    if (diff >= edge) continue;
    const keep = 1 - diff / edge;
    const k = blend * keep * keep;
    data[i] += dr * k;
    data[i + 1] += dg * k;
    data[i + 2] += db * k;
  }
}

// Exposure and contrast through one lookup table, then relight gradient, then saturation.
function toneBand(data, width, rows, top, height, plan) {
  const { table, saturation, relight, lx, ly } = plan;
  if (!table && saturation === 1 && !relight) return;
  for (let y = 0; y < rows; y += 1) {
    const rowTerm = ((top + y + 0.5) / height - 0.5) * ly;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (table) {
        r = table[r];
        g = table[g];
        b = table[b];
      }
      if (relight) {
        const gain = 1 + relight * 2 * (((x + 0.5) / width - 0.5) * lx + rowTerm);
        r *= gain;
        g *= gain;
        b *= gain;
      }
      if (saturation !== 1) {
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = luma + (r - luma) * saturation;
        g = luma + (g - luma) * saturation;
        b = luma + (b - luma) * saturation;
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
}

// Unsharp mask with a small coring so faint noise is not boosted.
function sharpenBand(data, width, rows, strength, work) {
  const { blur, tmp } = work;
  boxBlur(data, blur, tmp, width, rows, 1);
  const gain = strength * SHARPEN_GAIN;
  const end = width * rows * 4;
  for (let i = 0; i < end; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      const d = data[i + c] - blur[i + c];
      const over = Math.abs(d) - SHARPEN_CORING;
      if (over > 0) data[i + c] += (d < 0 ? -over : over) * gain;
    }
  }
}

function processBand(data, width, rows, top, height, plan, work) {
  if (plan.denoise > 0) denoiseBand(data, width, rows, plan.denoise, work);
  toneBand(data, width, rows, top, height, plan);
  if (plan.sharpen > 0) sharpenBand(data, width, rows, plan.sharpen, work);
}

function runBands(ctx, width, height, plan) {
  if (!(width > 0) || !(height > 0)) return;
  const rows = Math.max(MARGIN * 2, Math.floor(BAND_PIXELS / width));
  const needsBlur = plan.denoise > 0 || plan.sharpen > 0;
  const capacity = width * Math.min(height, rows + MARGIN * 2) * 4;
  const work = needsBlur
    ? { blur: new Uint8ClampedArray(capacity), tmp: new Uint8ClampedArray(capacity) }
    : null;
  const stride = width * 4;
  // Original rows the next band needs as its top margin (this band overwrites them).
  let saved = null;
  for (let y0 = 0; y0 < height; y0 += rows) {
    const y1 = Math.min(height, y0 + rows);
    const top = Math.max(0, y0 - MARGIN);
    const bottom = Math.min(height, y1 + MARGIN);
    const image = ctx.getImageData(0, top, width, bottom - top);
    const { data } = image;
    if (saved) data.set(saved, 0);
    saved = needsBlur && y1 < height
      ? data.slice((y1 - MARGIN - top) * stride, (y1 - top) * stride)
      : null;
    processBand(data, width, bottom - top, top, height, plan, work);
    ctx.putImageData(image, 0, top, 0, y0 - top, width, y1 - y0);
  }
}

/**
 * @param {Record<string, number> | null | undefined} value
 * @returns {null | ((ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number) => void)}
 */
export function createPicturePass(value) {
  if (!value || typeof value !== 'object') return null;
  const plan = buildPlan(value);
  if (!plan) return null;
  return (ctx, width, height) => runBands(ctx, width, height, plan);
}
