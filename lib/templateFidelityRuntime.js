import { templateVideoDependency } from './templateVideoDependency.js';
import { TEMPLATE_REFERENCE_PRIORITY } from './templateReferencePriority.js';
// Shared by browser and native request builders. No catalog, crypto, environment or provider dependency.
export function fidelityBlocked(contract, prompt = '') {
  return contract?.class === 'blocked-needs-video' || templateVideoDependency(prompt);
}
export function fidelityTemplateId(contract, prompt, modelId, inputs) {
  return ['like-for-like-safe', 'bound'].includes(contract?.class) && contract.allowedModels.includes(modelId)
    && prompt === contract.prompt
    && inputs && ((inputs.aspect_ratio ?? null) === contract.aspect
      && (inputs.duration_seconds ?? null) === contract.duration
      && (inputs.negative_prompt || '').slice(0, contract.negativeMax ?? 2000).trimEnd() === contract.negativePrompt) ? contract.id : undefined;
}
export function templatePhotoError(contract, width, height, count = 1) {
  if (!contract) return null;
  if (count !== (contract.class === 'bound' ? contract.slotCount : 1) || !contract.requiredReferences.imageMax) return 'presets.fidelity.singlePhoto';
  const min = contract.minPhotoDimension;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < min || height < min) return 'presets.fidelity.photoMinimum';
  return null;
}

// Bind only an unchanged source on the target model with every required photo
// supplied. Like-for-like photo templates also receive the catalog-wide
// reference-priority line recorded in their audited contract.
export function templateBoundPrompt(contract, prompt, modelId, count) {
  const supported = contract?.class === 'bound' || contract?.class === 'like-for-like-safe';
  const expectedCount = contract?.class === 'bound' ? contract.slotCount
    : contract?.identityLine ? contract.requiredReferences.imageMax : count;
  const guardedSource = contract?.identityLine ? `${TEMPLATE_REFERENCE_PRIORITY}\n\n${contract.sourcePrompt}` : contract?.sourcePrompt;
  return supported && modelId === contract.modelId && count === expectedCount
    && (prompt === contract.sourcePrompt || prompt === guardedSource) ? contract.prompt : prompt;
}

// Public capabilities carry the live, flag-aware maximum. Never enlarge it to fit a recipe.
export function templatePhotosUnavailable(contract, media) {
  return contract?.class === 'bound' && (!media?.image || (media.image.maxFiles ?? 1) < contract.slotCount);
}

// Original source excerpts explain every photo role, including already ordered tokens.
// These are user/source text, not translatable interface copy.
export function templatePhotoHints(contract) {
  if (contract?.class !== 'bound') return [];
  // A template whose prompt is private (lib/templatePromptPrivacy.js) carries its hints, cut out on the server.
  if (Array.isArray(contract.photoHints)) return contract.photoHints;
  return Array.from({ length: contract.slotCount }, (_, index) => {
    const item = contract.tokenMap.find(item => item.slot === index + 1);
    if (!item) return '';
    return sourceExcerpt(contract.sourcePrompt, item.offset - 40, item.offset + item.token.length + 40);
  });
}

// About 40 characters either side, widened to whole words, with "…" where the source goes on.
function sourceExcerpt(text, from, to) {
  let start = Math.max(0, from), end = Math.min(text.length, to);
  while (start > 0 && !/\s/.test(text[start - 1])) start--;
  while (end < text.length && !/\s/.test(text[end])) end++;
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}
