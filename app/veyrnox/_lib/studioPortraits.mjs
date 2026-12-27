import { publicSlotMax } from '../../../lib/generationSourceSlots.mjs';
import { REFERENCE_IMAGE_MODEL } from './imageTemplateModels.js';
import { unitPrice } from './createSwitchPrice.js';

const treatment = 'Make one original still. Render a nostalgic early 2000s low-poly portrait, angular forms, warm textured surfaces, rich shadows and subtle film grain. Keep the person in image 1 recognisable, including facial proportions, skin tone, hair and age. No text, logos or overlays.';
export const portraits = [
  {
    id: 'party-recast', name: 'Party Recast', aspect: 'auto', slots: ['Your portrait', 'Party scene'],
    direction: 'Use image 2 for the room, framing, lighting and pose only. Replace the central party guest with the person from image 1. A tiny striped party hat, red and mint balloons and a deadpan look at the camera. Do not blend identities.',
  },
  {
    id: 'ember-lounge', name: 'Ember Lounge', aspect: '9:16', slots: ['Your portrait'],
    direction: 'The subject sits calmly with coffee in a vintage red armchair. A dramatic projection of flames lights the wall behind them. A cool mint rim catches their hair. Keep the subject safe, expression unbothered, knees in frame.',
  },
  {
    id: 'midnight-desktop', name: 'Midnight Desktop', aspect: '9:16', slots: ['Your portrait'],
    direction: 'At an oak desk at midnight, the subject looks back over one shoulder towards the viewer. A beige CRT monitor with a moonlit mountain screensaver, keyboard, silver discs and a red desk lamp cast contrasting pools of light.',
  },
  {
    id: 'slice-of-life', name: 'Slice of Life', aspect: '1:1', slots: ['Your portrait'],
    direction: 'Make a playful avatar in a late-night wood-panelled pizzeria. The subject lifts a dripping slice from a whole pizza, mouth open in anticipation. A fine thread of melted cheese crosses the foreground. Keep the face and slice in the centre.',
  },
].map(({ direction, ...item }) => ({
  ...item, kind: 'image', group: 'remix', collection: 'Photo effects', model: REFERENCE_IMAGE_MODEL,
  poster: '/studio-portraits/' + item.id + '.webp', href: '/app/templates?studioCard=' + item.id + '#motion-templates',
  prompt: treatment + ' ' + direction,
}));

// Keep the original video projects in Remixes and at their saved links.
const alternates = ['paper-city', 'light-trail', 'backyard-orbit', 'petal-rain'];
export function trendingPortraits(items) {
  return items.map(item => portraits[alternates.indexOf(item.id)] || item);
}

export function portraitOffer(card, models) {
  const model = models.find(row => row.id === REFERENCE_IMAGE_MODEL);
  const slot = model?.media?.image;
  if (!model || model.gated || model.premium || model.kind !== 'image' || !model.takesPrompt ||
      !slot?.required || publicSlotMax(slot) < card.slots.length || slot.minFiles > card.slots.length ||
      Object.entries(model.media).some(([key, spec]) => key !== 'image' && spec?.required) ||
      !model.aspects?.includes(card.aspect) || card.prompt.length > model.promptMax) return null;
  const tiers = (model.resolutionTiers?.options || []).filter(tier => tier.label && tier.id && tier.multiplier > 0)
    .map(tier => ({ ...tier, price: unitPrice(model, tier) })).filter(tier => Number.isSafeInteger(tier.price) && tier.price > 0);
  const initial = tiers.find(tier => tier.label === '1K') || tiers.find(tier => tier.id === model.resolutionTiers.base);
  return initial ? { model, tiers, initial } : null;
}
