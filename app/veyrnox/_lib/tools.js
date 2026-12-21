// The /tools page: models that work on a file you already have, grouped by
// the job they do. Which models exist, what they take and what they cost all
// come from the live catalog; only the task names and one-line blurbs live
// here. A catalog model with a required upload and no task listed still
// shows under "More tools", except for workflows explicitly owned by Make
// Video or Audio Performance.

import { translator } from '../../../lib/i18n/translate.mjs';
import { internalModelId } from '../../../lib/publicModelIds.js';

export const TOOL_TASKS = [
  { key: 'upscale', label: 'Upscale', blurb: 'A larger, sharper copy of your image.', ids: ['topaz-upscale', 'upscale-2x-clean'] },
  { key: 'background', label: 'Remove background', blurb: 'Cut the subject out of a photo.', ids: ['bria-bg-remove', 'background-remove-fast'] },
  { key: 'expand', label: 'Expand', blurb: 'Extend an image beyond its edges.', ids: ['bria-expand'] },
  { key: 'edit', label: 'Edit with a prompt', blurb: 'Change an image by describing the change.', ids: ['nano-banana-pro-edit', 'nano-banana-pro-edit-grsai'] },
  { key: 'audio-separation', label: 'Separate vocals and instruments', blurb: 'Split your own audio into six separate tracks.', ids: ['demucs-stems'] },
  { key: 'video-sound', label: 'Add sound to a video', blurb: 'Generate sound that fits a short clip.', ids: ['mmaudio-v2-video'] },
  { key: 'video-upscale', label: 'Upscale video', blurb: 'A larger, sharper copy of your short clip.', ids: ['topaz-upscale-video'] },
];

// Task-led shortcuts inspired by Agent Studios. Every edit shortcut is backed by a live catalog model; unavailable
// models remove the shortcut instead of showing stale pricing or a dead route.
export const GUIDED_TOOLS = Object.freeze([
  {
    id: 'professional-headshot', modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'],
    titleKey: 'tools.guided.professionalHeadshot.title', blurbKey: 'tools.guided.professionalHeadshot.blurb',
    needsKey: 'tools.guided.professionalHeadshot.needs', promptKey: 'tools.guided.professionalHeadshot.prompt',
  },
  {
    id: 'background-changer', modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'],
    titleKey: 'tools.guided.backgroundChanger.title', blurbKey: 'tools.guided.backgroundChanger.blurb',
    needsKey: 'tools.guided.backgroundChanger.needs', promptKey: 'tools.guided.backgroundChanger.prompt',
  },
  {
    id: 'image-colorizer', modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'],
    titleKey: 'tools.guided.imageColorizer.title', blurbKey: 'tools.guided.imageColorizer.blurb',
    needsKey: 'tools.guided.imageColorizer.needs', promptKey: 'tools.guided.imageColorizer.prompt',
  },
  {
    id: 'owned-overlay-cleanup', modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'],
    titleKey: 'tools.guided.ownedOverlayCleanup.title', blurbKey: 'tools.guided.ownedOverlayCleanup.blurb',
    needsKey: 'tools.guided.ownedOverlayCleanup.needs', promptKey: 'tools.guided.ownedOverlayCleanup.prompt',
  },
]);

export const DIRECT_TOOLS = Object.freeze([
  { id: 'ai-character', titleKey: 'tools.guided.aiCharacter.title', blurbKey: 'tools.guided.aiCharacter.blurb', needsKey: 'tools.guided.aiCharacter.needs', href: '/app/oddlings', priceKey: 'tools.guided.livePrice' },
  { id: 'image-motion', titleKey: 'tools.guided.imageMotion.title', blurbKey: 'tools.guided.imageMotion.blurb', needsKey: 'tools.guided.imageMotion.needs', href: '/app/features/product-video-generator', priceKey: 'tools.guided.livePrice' },
  { id: 'video-enhancer', titleKey: 'tools.guided.videoEnhancer.title', blurbKey: 'tools.guided.videoEnhancer.blurb', needsKey: 'tools.guided.videoEnhancer.needs', href: '/app/editor', priceKey: 'tools.guided.openEditor' },
]);

// Public pages carry supplier-neutral ids (lib/publicModelIds.js); the lists here hold catalog ids.
const catalogId = (model) => internalModelId(model.id);

export function guidedToolById(id) {
  return GUIDED_TOOLS.find((tool) => tool.id === id) || null;
}

export function guidedTools(models) {
  const available = GUIDED_TOOLS.flatMap((tool) => {
    const model = tool.modelIds.map((id) => models.find((item) => catalogId(item) === id && !item.gated)).find(Boolean);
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
// The photo models that follow a prompt. Create lists them too while a photo is attached.
export const PHOTO_EDIT_IDS = new Set(TOOL_TASKS.find((task) => task.key === 'edit').ids);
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
  const tools = models.filter((model) => isTool(model) && !excluded.has(catalogId(model)));
  const taskOf = (id) => TOOL_TASKS.find((t) => t.ids.includes(id));
  const groups = TOOL_TASKS.map((t) => ({ key: t.key, label: t.label, blurb: t.blurb, tools: tools.filter((m) => t.ids.includes(catalogId(m))) }));
  groups.push({ ...OTHER, tools: tools.filter((m) => !taskOf(catalogId(m))) });
  return groups.filter((g) => g.tools.length > 0);
}
