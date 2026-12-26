import DECEMBER_TREND_RECORDS from './decemberTrendRecords.json' with { type: 'json' };
import { SYNTX_100_IMAGE_TEMPLATES } from './imageTemplatesSyntx100.js';
import { SYNTX_PHOTO_IMAGE_TEMPLATES } from './imageTemplatesSyntxPhoto.js';
import { IMAGE_SOURCE_PROMPT_RECORDS } from './imageSourcePromptRecords.js';

import { imageTemplatesEnabled } from './imageTemplatesFlag.js';
export { imageTemplatesEnabled } from './imageTemplatesFlag.js';

const CHRISTMAS_IMAGE_TEMPLATES = [
  { id: 'flying-elf', name: 'FLYING ELF', model: 'nano-banana-kie', aspect: '16:9',
    prompt: IMAGE_SOURCE_PROMPT_RECORDS['flying-elf'].prompt, promptOrigin: 'community-source-exact' },
  { id: 'christmas-tree-ornament', name: 'CHRISTMAS TREE ORNAMENT', model: 'nano-banana-pro-edit-grsai', aspect: '3:4',
    photo: Object.freeze({ required: true, count: 1 }),
    prompt: IMAGE_SOURCE_PROMPT_RECORDS['christmas-tree-ornament'].prompt, promptOrigin: 'community-source-exact' },
].map((template) => Object.freeze({
  ...template, kind: 'image', category: 'CHRISTMAS', isNew: true,
  previewAspect: template.aspect.replace(':', ' / '),
  previewImage: `/showcase/christmas/${template.id}.webp`,
  bg: 'linear-gradient(145deg, #163d35, #702e35 65%, #c59a54)',
}));

// These three source prompts explicitly ask for a reference even though the feed omits its minimum.
const referenceOverrides = new Set(['vhs-cassette', 'whimsical-gothic', 'soft-toy']);
const decemberImages = Object.entries(DECEMBER_TREND_RECORDS).map(([id, record]) => {
  const photo = record.sourceMinFiles === 1 || referenceOverrides.has(id);
  return Object.freeze({
    id, name: record.sourceTitle.toUpperCase(), kind: 'image', isNew: true,
    model: photo ? 'nano-banana-pro-edit-grsai' : 'nano-banana-kie',
    ...(photo ? { photo: Object.freeze({ required: true, count: 1 }) } : {}),
    category: record.category, aspect: record.sourceAspect, previewAspect: record.previewAspect,
    previewImage: `/showcase/${record.category === 'CHRISTMAS' ? 'christmas' : 'images'}/${id}.webp`,
    bg: 'linear-gradient(145deg,#152a38,#61516c 65%,#be9b7d)',
    prompt: record.prompt, promptOrigin: 'community-source-exact',
  });
});

export const IMAGE_TEMPLATES = Object.freeze([...CHRISTMAS_IMAGE_TEMPLATES, ...SYNTX_100_IMAGE_TEMPLATES, ...SYNTX_PHOTO_IMAGE_TEMPLATES, ...decemberImages]);
// Retain audited source records and ID reservations without publishing cards that have no artwork.
export const UNPUBLISHED_IMAGE_TEMPLATE_IDS = Object.freeze(['flying-elf', 'christmas-tree-ornament']);
const unpublishedImageTemplateIds = new Set(UNPUBLISHED_IMAGE_TEMPLATE_IDS);

export const isImageTemplate = (template) => template?.kind === 'image';
export function publishedImageTemplates() {
  return imageTemplatesEnabled()
    ? IMAGE_TEMPLATES.filter((template) => isImageTemplate(template) && !unpublishedImageTemplateIds.has(template.id))
    : [];
}
