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
  edit: { modality: 'image-to-image', images: 1 },
  still: { modality: 'text-to-image', cinema: true },
  sound: { modality: 'text-to-audio' },
};

export function workflowOffers(models, mode) {
  if (!Object.hasOwn(workflows, mode)) return [];
  const flow = workflows[mode];
  return models.flatMap(model => {
    if (!model.id || model.gated || model.premium || !model.takesPrompt || model.takesPlan ||
      model.takesTopic || model.takesVoice || model.isEdit || model.isSpeech ||
      model.modality !== flow.modality || !Number.isSafeInteger(model.credits) || model.credits < 1) return [];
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
    resolution: tier?.id || model.presentation?.resolutionLabel || '',
    price: unitPrice(model, tier, seconds) };
}

export const remixOptions = ['painting','anime','dance','neon'];
export const frameFields = { clip:['addClip'], photos:['first','last'] };
