import { publicModelId } from '../../../lib/publicModelIds.js';

const isPhoto = (item) => item.frames.length === 1 && item.frames[0] === item.file;
const stillsOf = (item) => (isPhoto(item) ? [item.file] : item.frames.filter((frame) => frame !== item.file));

const FIXED_BRIEFS = { frames: 'framesBrief', extend: 'extendBrief', restyle: 'restyleBrief' };

const photoModels = new Map([
  ['seedance-2.6-flash', 'seedance-2.6-flash-photo'],
  ['nano-banana-3', 'nano-banana-3-edit'],
  ['nano-banana-pro-a2', 'nano-banana-pro-edit-a2'],
]);

// Choices already satisfy the current file count, price and workflow. Never
// construct an unavailable edit model or override an explicit selection.
export function referenceModel(choices, selected, textModel, hasEndpoints) {
  const paired = photoModels.get(publicModelId(textModel));
  return choices.find(item => item.id === selected)
    || (paired && choices.find(item => publicModelId(item.id) === paired && (!hasEndpoints || item.media?.endImage)))
    || choices[0];
}

export function outputSizes(kind) {
  if (kind === 'video') return ['480p', '720p', '1080p', '4K'];
  return kind === 'image' ? ['1K', '2K', '4K'] : [];
}

// An export preference never sets the billable resolution. Only the in-memory
// handoff can supply the original files for finishing in the same tab.
export function finishPlan(model, params, media) {
  if (!model || !['image', 'video'].includes(model.kind)) return null;
  const sizes = params.getAll('saveSize');
  const target = sizes.length === 1 && outputSizes(model.kind).includes(sizes[0]) ? sizes[0] : '';
  const inputs = media?.images || (media?.image ? [media.image] : []);
  const finish = model.kind === 'video' && media?.finish;
  const valid = (finish?.mode === 'frames' && inputs.length === 2 && finish.files?.first === inputs[0] && finish.files?.last === inputs[1])
    || (finish?.mode === 'extend' && inputs.length === 1 && finish.files?.original instanceof Blob)
    || (finish?.mode === 'restyle' && inputs.length === 3 && finish.files?.soundtrack instanceof Blob);
  if (!target && !valid) return null;
  return { modelId: model.id, target, inputs,
    mode: valid ? finish.mode : model.kind, files: valid ? finish.files : {},
    lockEndpoints: valid && finish.mode === 'frames' };
}

export function currentFinish(plan, modelId, sources) {
  if (!plan || plan.modelId !== modelId) return null;
  if (plan.inputs.length && (plan.inputs.length !== sources.length ||
    plan.inputs.some((image, i) => sources[i]?.file !== image))) return null;
  return plan;
}

export function referencePlan(items, video, requested) {
  const list = Array.isArray(items) ? items : [];
  const defaultMode = video ? 'reference' : 'edit';
  const allPhotos = list.every(isPhoto);

  const modes = [defaultMode];
  if (video && list.length === 2 && allPhotos) modes.push('frames');
  if (video && list.length === 1 && !allPhotos) modes.push('extend', 'restyle');

  const mode = modes.includes(requested) ? requested : defaultMode;
  const stills = list.flatMap(stillsOf);
  const frames = mode === 'extend' ? stills.slice(-1) : stills;

  let files = {};
  if (mode === 'frames') files = { first: list[0].file, last: list[1].file };
  if (mode === 'extend') files = { original: list[0].file };
  if (mode === 'restyle') files = { soundtrack: list[0].file };

  let brief = FIXED_BRIEFS[mode];
  if (!brief) {
    if (mode === 'edit') brief = 'editBrief';
    else brief = allPhotos ? 'motionBrief' : 'clipBrief';
  }

  return { modes, mode, frames, files, brief, lockEndpoints: mode === 'frames' };
}

const IMAGE_MIME = /^image\/[^\s/;]+$/i;

const CLIP_OFFER_IDS = Object.freeze({
  restyle: 'seedance-2.5-edit',
  extend: 'seedance-2.5-extend',
});

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const isBlobOf = (value, mimePattern) => value instanceof Blob && value.size > 0 && mimePattern.test(value.type);

const hasRequiredSlotBesides = (slots, ...allowedNames) =>
  Object.entries(slots).some(([name, slot]) => !allowedNames.includes(name) && slot?.required === true);

const isFrameSlot = (slot) =>
  isRecord(slot) && (slot.maxFiles === undefined || (typeof slot.maxFiles === 'number' && slot.maxFiles >= 1));

export function nativeEndpoints(model, media) {
  if (!isRecord(model) || model.kind !== 'video' || model.modality !== 'image-to-video' || model.gated || model.premium) {
    return null;
  }

  const slots = model.media;
  if (
    !isRecord(slots) ||
    !isFrameSlot(slots.image) ||
    !isFrameSlot(slots.endImage) ||
    hasRequiredSlotBesides(slots, 'image', 'endImage')
  ) {
    return null;
  }

  const images = media?.images;
  if (media?.finish?.mode !== 'frames' || !Array.isArray(images) || images.length !== 2) return null;

  const { first, last } = media.finish.files ?? {};
  if (first === last || !isBlobOf(first, IMAGE_MIME) || !isBlobOf(last, IMAGE_MIME)) return null;
  if (images[0] !== first || images[1] !== last) return null;

  return { image: first, endImage: last };
}

function clipModel(offers, mode) {
  if (!Array.isArray(offers) || typeof mode !== 'string' || !Object.hasOwn(CLIP_OFFER_IDS, mode)) return null;

  const id = CLIP_OFFER_IDS[mode];
  const matches = offers.filter((offer) => offer?.id === id);
  if (matches.length !== 1) return null;

  const [offer] = matches;
  const slots = offer.media;
  if (offer.gated || offer.premium || offer.modality !== 'video-to-video' || !Number.isSafeInteger(offer.credits) || offer.credits <= 0) return null;
  if (!isRecord(slots) || hasRequiredSlotBesides(slots, 'video')) return null;

  const slot = slots.video;
  if (!isRecord(slot) || slot.required !== true || slot.maxFiles !== 1) return null;
  return offer;
}

// A whole-clip action opens its own measured quote. Never add it to text generation.
export function clipOptions(offers) {
  return Object.keys(CLIP_OFFER_IDS).flatMap(mode => {
    const item = clipModel(offers, mode);
    if (!item) return [];
    const { minSeconds = 4, maxSeconds = mode === 'extend' ? 6 : 10 } = item.media.video;
    return [{ item, mode, name: 'Seedance 2.5', lengths: minSeconds + '–' + maxSeconds + 's',
      price: mode === 'restyle' ? item.credits + '–' + item.credits * 2 : String(item.credits) }];
  });
}

export function nativeClipOffer(offers, mode, file, seconds) {
  if (!(file instanceof Blob) || file.type !== 'video/mp4' || !file.size) return null;
  const offer = clipModel(offers, mode);
  if (!offer) return null;
  const slot = offer.media.video;
  // Local metadata only filters the menu. The server measures the uploaded
  // source independently for admission and pricing.
  if (!Number.isFinite(seconds) || seconds < (slot.minSeconds ?? 4)
    || seconds > (slot.maxSeconds ?? (mode === 'extend' ? 6 : 10))) return null;

  const { maxBytesExclusive } = slot;
  if (maxBytesExclusive !== undefined && !(Number.isFinite(maxBytesExclusive) && file.size < maxBytesExclusive)) {
    return null;
  }

  if (slot.contentTypes && !slot.contentTypes.includes(file.type)) return null;
  return offer;
}

const isKnownKind = (kind) => kind === 'video' || kind === 'image';
const isNonEmptyString = (value) => typeof value === 'string' && value !== '';
const isPositiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

const isOffer = (offer) =>
  offer !== null &&
  typeof offer === 'object' &&
  offer.model !== null &&
  typeof offer.model === 'object';

// Video offers must list this exact duration. Image offers have no duration to match.
const supportsDuration = (offer, kind, seconds) =>
  kind !== 'video' ||
  (Array.isArray(offer.durations) && offer.durations.some((d) => d === seconds));

const SIZE_LABEL = /^([1-9]\d*)(?:\.(\d*[1-9]))?([pk])$/i;
const MIN_LINES = 144;
const MAX_LINES = 4320;
const MAX_THOUSANDS = 16;

// Supplier labels like ' 768P ' or '1.5k' become '768p' and '1.5K'. Fractional
// line counts and out-of-range values are refused, never rounded.
const readSize = (raw, kind) => {
  if (typeof raw !== 'string') return null;
  const match = SIZE_LABEL.exec(raw.trim());
  if (!match) return null;
  const [, whole, fraction, unit] = match;
  const isK = unit.toLowerCase() === 'k';
  if (fraction && !isK) return null;
  if (kind === 'image' && !isK) return null;
  if (kind === 'video' && isK && Number(whole) < 2) return null;
  const value = Number(fraction ? `${whole}.${fraction}` : whole);
  if (isK ? value > MAX_THOUSANDS : value < MIN_LINES || value > MAX_LINES) return null;
  return { label: `${whole}${fraction ? `.${fraction}` : ''}${isK ? 'K' : 'p'}`, unit: isK ? 1 : 0, value };
};

// The model owns generation tiers. outputSizes is for local export only.
const readChoice = (raw, kind) => {
  const size = readSize(raw?.label, kind);
  if (!size || typeof raw.tierId !== 'string' || !isPositiveInteger(raw.price)) return null;
  return { ...size, tierId: raw.tierId, price: raw.price };
};

// Current-model choices win; otherwise the lowest price. Strict comparison keeps
// the earliest input on ties.
const beats = (candidate, incumbent) => {
  if (incumbent === undefined) return true;
  if (candidate.isCurrent !== incumbent.isCurrent) return candidate.isCurrent;
  return candidate.price < incumbent.price;
};

// Steps are scoped to one model. The provider's billing option can differ
// from delivered time (e.g. 5s billed for a fixed 8s clip).
export function videoLengthChoices(model, resolve) {
  if (model?.kind !== 'video' || model.gated || model.premium || model.isEdit
    || model.takesPlan || model.takesTopic || !Array.isArray(model.durations)) return [];
  const steps = new Map();
  for (const seconds of model.durations) {
    if (!isPositiveInteger(seconds)) continue;
    const { label, price } = resolve(seconds);
    if (!isPositiveInteger(price) || !/^[1-9]\d*s$/.test(label) || steps.has(label)) continue;
    steps.set(label, { label, seconds, price });
  }
  return [...steps.values()].sort((a, b) => parseInt(a.label, 10) - parseInt(b.label, 10));
}

export function nativeSizeChoices(offers, currentId, seconds, resolve) {
  if (!Array.isArray(offers) || typeof resolve !== 'function') return [];

  const current = offers.find((o) => isOffer(o) && o.model.id === currentId);
  if (current === undefined) return [];

  const { kind, modality, gated, premium } = current.model;
  if (gated || premium || !currentId) return [];
  if (!isKnownKind(kind) || !isNonEmptyString(modality)) return [];

  const bestBySize = new Map();

  for (const offer of offers) {
    if (!isOffer(offer)) continue;
    const { model } = offer;
    if (model.kind !== kind || model.modality !== modality) continue;
    if (model.gated || model.premium) continue;
    if (!supportsDuration(offer, kind, seconds)) continue;

    const rows = new Map();
    const conflicts = new Set();
    for (const raw of resolve(offer, seconds) || []) {
      const choice = readChoice(raw, kind);
      if (!choice) continue;
      const seen = rows.get(choice.label);
      if (!seen) rows.set(choice.label, choice);
      else if (seen.tierId !== choice.tierId || seen.price !== choice.price) conflicts.add(choice.label);
    }

    const isCurrent = model.id === currentId;
    for (const choice of rows.values()) {
      if (conflicts.has(choice.label)) continue;
      const candidate = { offer, ...choice, isCurrent };
      if (beats(candidate, bestBySize.get(choice.label))) {
        bestBySize.set(choice.label, candidate);
      }
    }
  }

  return [...bestBySize.values()]
    .sort((a, b) => a.unit - b.unit || a.value - b.value)
    .map(({ offer, label, tierId, price }) => ({ offer, label, tierId, price }));
}
