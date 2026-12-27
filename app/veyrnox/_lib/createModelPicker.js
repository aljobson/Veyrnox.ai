import { searchStudioModels } from './searchStudioModels.mjs';
import { modelBadges, modelSummary } from './modelSummaries.js';

export function filterModelsForPicker(models, query = '') {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return models;

  // Keep capability and family searches broad. A numbered release must match
  // the actual model, so a Flash or Pro variant never stands in for it.
  if (/\d+\.\d+/.test(wanted) && /\p{L}/u.test(wanted)) {
    return searchStudioModels(models.map(item => ({ item, name: item.name })), wanted).matches.map(row => row.item);
  }

  return models.filter((model) => [
    model.name,
    modelSummary(model),
    ...modelBadges(model),
    ...Object.entries(model.media || {}).filter(([, spec]) => spec?.required).flatMap(([kind]) => [`${kind} ref`, `${kind} reference`]),
  ].some((value) => String(value || '').toLowerCase().includes(wanted)));
}

export function createActionLabel(model, count = 1, t) {
  if (!model) return t('app.create.journey.create');
  if (model.kind === 'image' && count > 1) return t('app.create.action.images', { count });

  const media = model.media || {};
  if (model.kind === 'video' && media.image?.required) return t('app.create.action.animate');
  if (model.kind === 'audio' && media.video?.required) return t('app.create.action.sound');
  if (model.kind === 'image' && media.image?.required) return t('app.create.action.transform');

  return model.kind === 'video'
    ? t('app.create.action.video')
    : model.kind === 'audio'
      ? t('app.create.action.audio')
      : model.kind === 'image'
        ? t('app.create.action.image')
        : t('app.create.action.result');
}
