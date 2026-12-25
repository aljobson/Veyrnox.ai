import { templateCatalogCredits } from './templateCatalogPrice.js';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { shotPrompt } from './motionTemplates.mjs';

// Local media is never uploaded. Only an explicitly chosen Library asset
// can enable a reference model. Models without a ratio inherit the source.
export function motionOffers(models, project, index, kind, reference = false, garment = false, duration = null) {
  if (kind !== 'video' && kind !== 'image') return [];
  const prompt = shotPrompt(project, index, kind, garment);
  return models.flatMap(model => {
    if (!model?.id || model.modality !== (reference ? 'image-to-' : 'text-to-') + kind || !model.takesPrompt
      || model.gated || model.isEdit || model.takesTopic || model.takesPlan
      || model.takesVoice || model.isSpeech || model.promptMax < prompt.length
      || (reference && !model.media?.image)
      || (garment && !(model.media?.image?.maxFiles >= 2))
      || Object.entries(model.media || {}).some(([key, slot]) => slot?.required && !(reference && key === 'image'))
      || (!(reference && !model.aspects) && !model.aspects?.includes(project.ratio))) return [];
    const seconds = kind === 'video' ? model.durations?.find(value => Number.isInteger(value) && value > 0 && value <= 60 && (duration === null || value === duration)) : null;
    if (kind === 'video' && (!seconds || (duration !== null && model.presentation?.fixedDurationLabel))) return [];
    const credits = templateCatalogCredits({ modelId: model.id, credits: model.credits, durationSeconds: seconds });
    if (!credits) return [];
    return [{
      id: model.id, name: model.name, credits,
      length: seconds ? model.presentation?.fixedDurationLabel || seconds + 's' : null,
      draft: { prompt, model: model.id, aspect: model.aspects ? project.ratio : null, ...(seconds ? { durationSeconds: seconds } : {}) },
      href: '/app/create?model=' + encodeURIComponent(publicModelId(model.id)) + (seconds ? '&duration=' + seconds + 's' : ''),
    }];
  }).sort((a, b) => a.credits - b.credits);
}

// A provider can use a billing duration different from its fixed output length.
// Keep fixed-length offers in the model-default list and use their display label.
export function clipLengths(models, project, index, reference) {
  const eligible = new Set(motionOffers(models,project,index,'video',reference).map(m=>m.id));
  return [...new Set(models.filter(m=>eligible.has(m.id) && !m.presentation?.fixedDurationLabel)
    .flatMap(m=>m.durations || []).filter(n=>Number.isInteger(n) && n>0 && n<=60))].sort((a,b)=>a-b);
}

// Only quote a sequence when the same live offer can fulfill every prompt.
// A single-shot option can still be opened in Create when other shots do not fit.
export function motionQuote(models, project, index = 0, kind = 'video', reference = false, choice = '', duration = null) {
  const options = project.scenes.map((_,i)=>motionOffers(models,project,i,kind,reference,false,duration));
  const offers = options[index] || [];
  const coversAll = offer => options.every(list=>list.some(item=>item.id===offer.id && item.credits===offer.credits));
  const selected = offers.find(item=>item.id===choice) || offers.find(coversAll) || offers[0];
  const total = selected && coversAll(selected) ? selected.credits * project.scenes.length : null;
  return {offers, selected, total};
}
