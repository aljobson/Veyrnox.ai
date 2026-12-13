import { modelBadges, modelSummary } from './modelSummaries.js';

export function filterModelsForPicker(models, query = '') {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return models;

  return models.filter((model) => [
    model.name,
    modelSummary(model),
    ...modelBadges(model),
    ...Object.entries(model.media || {}).filter(([, spec]) => spec?.required).flatMap(([kind]) => [`${kind} ref`, `${kind} reference`]),
  ].some((value) => String(value || '').toLowerCase().includes(wanted)));
}

export function createActionLabel(model, count = 1) {
  if (!model) return 'Create';
  if (model.kind === 'image' && count > 1) return `Create ${count} images`;

  const media = model.media || {};
  if (model.kind === 'video' && media.image?.required) return 'Animate image';
  if (model.kind === 'audio' && media.video?.required) return 'Add sound to video';
  if (model.kind === 'image' && media.image?.required) return 'Transform image';

  return model.kind === 'video'
    ? 'Create video'
    : model.kind === 'audio'
      ? 'Create audio'
      : model.kind === 'image'
        ? 'Create image'
        : 'Create result';
}
