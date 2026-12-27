import { publicModelId } from '../../../lib/publicModelIds.js';
import { activeTierOf, unitPrice } from './createSwitchPrice.js';
import { outputDurationLabel } from './chatMedia.js';
import { publicSlotMax } from '../../../lib/generationSourceSlots.mjs';

// A workflow only prepares a draft. Create remains the sole owner of files,
// account allowances, consent, the final price and submission.
export const workflows = {
  animate: { modality: 'image-to-video', images: 1 },
  reference: { modality: 'image-to-video', images: 2 },
  frames: { modality: 'image-to-video', images: 2 },
  extend: { modality: 'image-to-video', images: 1, samples: [1] },
  restyle: { modality: 'image-to-video', images: 3, samples: [0, 0.5, 1] },
  video: { modality: 'text-to-video' },
  film: { modality: 'text-to-video', cinema: true },
  image: { modality: 'text-to-image' },
  upscale: { modality: 'image-to-image', images: 1 },
  edit: { modality: 'image-to-image', images: 1 },
  still: { modality: 'text-to-image', cinema: true },
  sound: { modality: 'text-to-audio' },
};

export function workflowOffers(models, mode) {
  if (!Object.hasOwn(workflows, mode)) return [];
  const flow = workflows[mode];
  return models.flatMap(model => {
    if (!model.id || model.gated || model.premium || model.takesPlan ||
      model.takesTopic || model.takesVoice || model.isEdit || model.isSpeech ||
      model.modality !== flow.modality || !Number.isSafeInteger(model.credits) || model.credits < 1) return [];
    if (mode === 'upscale') {
      if (model.kind !== 'image' || model.takesPrompt || !['topaz-upscale','upscale-2x-clean'].includes(publicModelId(model.id))) return [];
    } else if (!model.takesPrompt) return [];
    if (mode === 'sound' && !['suno-sounds', 'elevenlabs-sound-effects'].includes(model.id)) return [];
    const media = model.media || {};
    const end = mode === 'frames' && !!media.endImage;
    if (flow.images && (!media.image || publicSlotMax(media.image) < (end ? 1 : flow.images))) return [];
    if (Object.entries(media).some(([key, slot]) => slot?.required &&
      !(key === 'image' && flow.images) && !(key === 'endImage' && end))) return [];
    const durations = model.kind === 'video' ? (model.durations || []).filter(s => Number.isInteger(s) && s > 0) : [null];
    if (!durations.length) return [];
    const seconds = durations.includes(5) ? 5 : durations[0];
    const price = unitPrice(model, activeTierOf(model), seconds);
    return [{ model, end, durations, seconds, price }];
  }).sort((a, b) => Number(b.end) - Number(a.end) || a.price - b.price);
}

export function workflowQuote(offer, duration, resolution) {
  const { model, durations } = offer;
  const seconds = durations.includes(duration) ? duration : offer.seconds;
  const tier = activeTierOf(model, resolution);
  return { seconds, tier, length: seconds ? outputDurationLabel(model, seconds) : '',
    resolution: tier?.label || tier?.id || model.presentation?.resolutionLabel || '',
    price: unitPrice(model, tier, seconds) };
}

export const remixOptions = ['painting','anime','dance','neon'];
export const frameFields = { clip:['addClip'], photos:['first','last'] };

// A preset picks a compatible offer and, when available, its actual priced
// tier. It never injects an unsupported "quality" field into an order.
const recipes = {
  'text-to-video': [
    ['basic', 'veo-3.1-lite-a1', '720p'],
    ['pro', 'veo-3.1-lite-a1', '1080p'],
  ],
  'image-to-video': [
    ['basic', 'kling-3.0-standard-i2v'],
    ['pro', 'kling-3.0-i2v-a1'],
  ],
  'text-to-image': [
    ['fast', 'nano-banana-a1'],
    ['standard', 'nano-banana-3'],
    ['professional', 'nano-banana-pro-a2'],
  ],
  'image-to-image': [
    ['standard', 'nano-banana-3-edit'],
    ['professional', 'nano-banana-pro-edit-a2'],
  ],
};

export function workflowPresets(offers, modality) {
  return (recipes[modality] || []).flatMap(([key, id, size]) => {
    const offer = offers.find(({ model }) => model.modality === modality &&
      !model.gated && !model.premium && publicModelId(model.id) === id);
    if (!offer) return [];
    const quote = workflowQuote(offer, null, size);
    if (size && quote.tier?.id !== size) return [];
    return [{ key, offer, quote }];
  });
}
