import { publicModelId } from '../../../lib/publicModelIds.js';
import { workflowQuote } from './createWorkflows.js';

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
