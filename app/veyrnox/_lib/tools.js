// The /tools page: models that work on a file you already have, grouped by
// the job they do. Which models exist, what they take and what they cost all
// come from the live catalog; only the task names and one-line blurbs live
// here. A catalog model with a required upload and no task listed still
// shows under "More tools", except for workflows explicitly owned by Make
// Video or Audio Performance.

import { translator } from '../../../lib/i18n/translate.mjs';

export const TOOL_TASKS = [
  { key: 'upscale', label: 'Upscale', blurb: 'Make an image larger and sharper.', ids: ['topaz-upscale', 'upscale-2x-clean'] },
  { key: 'background', label: 'Remove background', blurb: 'Cut the subject out of a photo.', ids: ['bria-bg-remove', 'background-remove-fast'] },
  { key: 'expand', label: 'Expand', blurb: 'Extend an image beyond its edges.', ids: ['bria-expand'] },
  { key: 'edit', label: 'Edit with a prompt', blurb: 'Change an image by describing the change.', ids: ['nano-banana-pro-edit', 'nano-banana-pro-edit-grsai'] },
  { key: 'audio-separation', label: 'Separate vocals and instruments', blurb: 'Split your own audio into six separate tracks.', ids: ['demucs-stems'] },
  { key: 'video-sound', label: 'Add sound to a video', blurb: 'Generate sound that fits a short clip.', ids: ['mmaudio-v2-video'] },
  { key: 'video-upscale', label: 'Upscale video', blurb: 'Make a short clip larger and sharper.', ids: ['topaz-upscale-video'] },
];

// Task-led shortcuts inspired by Agent Studios. Every edit shortcut is backed by a live catalog model; unavailable
// models remove the shortcut instead of showing stale pricing or a dead route.
export const GUIDED_TOOLS = Object.freeze([
  {
    id: 'professional-headshot', title: 'Professional headshot', blurb: 'Polish a permitted adult portrait while preserving identity.',
    modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'a permitted adult portrait',
    prompt: 'Create a polished professional headshot from this permitted adult portrait. Preserve the person’s identity, facial proportions, skin texture, hair, and age. Use natural studio lighting, a clean neutral background, realistic wardrobe, and an honest photographic finish.',
  },
  {
    id: 'background-changer', title: 'Background changer', blurb: 'Replace the setting without changing the subject.',
    modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'an image and a new setting',
    prompt: 'Replace the background with a setting I describe. Preserve the main subject, identity, pose, product details, framing, and edge quality. Match lighting direction, colour spill, depth of field, shadows, and perspective so the edit remains believable.',
  },
  {
    id: 'image-colorizer', title: 'Image colorizer', blurb: 'Add restrained, plausible colour to a black-and-white image.',
    modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'a black-and-white image you may edit',
    prompt: 'Colorize this black-and-white image with restrained, historically and physically plausible colour. Preserve every person, object, texture, mark, crop, and tonal relationship. Do not beautify faces, replace details, or invent text.',
  },
  {
    id: 'owned-overlay-cleanup', title: 'Owned overlay cleanup', blurb: 'Remove an overlay from work you own or may alter.',
    modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'an image you own or have permission to alter',
    prompt: 'Remove only the visible overlay or watermark that I own or have explicit permission to alter. Reconstruct the covered area consistently with the surrounding image. Preserve all other content, people, products, framing, and text exactly.',
  },
]);

export const DIRECT_TOOLS = Object.freeze([
  { id: 'ai-character', title: 'AI character', blurb: 'Create an original fictional adult character with a reusable identity passport.', needs: 'an original character brief', href: '/app/oddlings', price: 'Live price inside' },
  { id: 'image-motion', title: 'Image motion', blurb: 'Turn an owned still into a short product clip with a controlled motion brief.', needs: 'an image and motion direction', href: '/app/features/product-video-generator', price: 'Live price inside' },
  { id: 'video-enhancer', title: 'Video enhancer', blurb: 'Bring a short clip into the editor for colour, timing, and finishing.', needs: 'a short video', href: '/app/editor', price: 'Open editor' },
]);

export function guidedToolById(id) {
  return GUIDED_TOOLS.find((tool) => tool.id === id) || null;
}

export function guidedTools(models) {
  const available = GUIDED_TOOLS.flatMap((tool) => {
    const model = tool.modelIds.map((id) => models.find((item) => item.id === id && !item.gated)).find(Boolean);
    return model ? [{ ...tool, modelId: model.id, credits: model.credits, href: `/app/create?model=${encodeURIComponent(model.id)}&tool=${encodeURIComponent(tool.id)}` }] : [];
  });
  return [...available, ...DIRECT_TOOLS];
}

// One workflow, one owner. These models require uploads, but they must not fall
// through into "More tools": photo animation belongs to Make Video; avatar and
// lip sync belong to Audio Performance (and lip sync is also built into Music Video).
export const TOOL_DIRECTORY_EXCLUDED_IDS = Object.freeze([
  'kling-3.0-i2v', 'kling-3.0-standard-i2v', 'kling-3.0-i2v-kie',
  'kling-avatar-v2', 'latentsync',
]);

// Utility transformations belong only to Tools. Performance workflows are also
// excluded from the generic Create picker, while photo-to-video remains in Make Video.
export const DEFAULT_CREATE_EXCLUDED_IDS = new Set([
  ...TOOL_TASKS.flatMap((task) => task.ids),
  'kling-avatar-v2', 'latentsync',
]);
const OTHER = { key: 'other', label: 'More tools', blurb: 'Other models that start from your own file.' };

const SLOT_LABEL = { image: 'an image', video: 'a video', audio: 'audio' };
const ENGLISH = translator('en');

/** True for a model that cannot run without an upload. */
export function isTool(model) {
  return Object.values(model?.capabilities?.media || {}).some((spec) => spec && spec.required);
}

/**
 * "an image and audio": the uploads a tool requires, in words. `t` is a
 * translator (lib/i18n/translate.mjs); with none the words are English.
 */
export function toolNeeds(model, t = ENGLISH) {
  const slots = Object.entries(model?.capabilities?.media || {}).filter(([, spec]) => spec && spec.required)
    .map(([slot]) => (SLOT_LABEL[slot] ? t(`tools.slot.${slot}`) : slot));
  return slots.reduce((joined, slot) => (joined ? t('tools.and', { a: joined, b: slot }) : slot), '');
}

/**
 * @param {Array<{id:string, capabilities?:object}>} models  shelf models from the catalog
 * @returns {Array<{key:string,label:string,blurb:string,tools:Array}>} non-empty groups, in TOOL_TASKS order
 */
export function toolGroups(models) {
  const excluded = new Set(TOOL_DIRECTORY_EXCLUDED_IDS);
  const tools = models.filter((model) => isTool(model) && !excluded.has(model.id));
  const taskOf = (id) => TOOL_TASKS.find((t) => t.ids.includes(id));
  const groups = TOOL_TASKS.map((t) => ({ key: t.key, label: t.label, blurb: t.blurb, tools: tools.filter((m) => t.ids.includes(m.id)) }));
  groups.push({ ...OTHER, tools: tools.filter((m) => !taskOf(m.id)) });
  return groups.filter((g) => g.tools.length > 0);
}
