import { templateCatalogCredits } from './templateCatalogPrice.js';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { pricedDuration } from '../../../lib/veoLiteDuration.js';
import { sceneLengths } from './motionFormats.mjs';
import { shotPrompt } from './motionTemplates.mjs';

// The slider uses delivered seconds. Veo Lite's fixed 8s costs one 5s unit.
// An approximate label with no known mapping stays in the default model list.
export function outputLength(model, seconds) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) return null;
  const mapped = model.presentation?.durationByOption?.[seconds];
  const fixed = model.presentation?.fixedDurationLabel;
  if (mapped == null && !fixed) return seconds;
  const output = Number(/^([1-9]\d?)\s*s?$/i.exec(String(mapped ?? fixed).trim())?.[1]);
  if (!(output <= 60)) return null;
  return mapped != null || pricedDuration(model.id, output) === seconds ? output : null;
}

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
    const seconds = kind === 'video' ? model.durations?.find(value => duration === null
      ? Number.isInteger(value) && value > 0 && value <= 60
      : outputLength(model, value) === duration) : null;
    if (kind === 'video' && !seconds) return [];
    const credits = templateCatalogCredits({ modelId: model.id, credits: model.credits, durationSeconds: seconds });
    if (!credits) return [];
    const delivered = outputLength(model, seconds);
    return [{
      id: model.id, name: model.name, credits,
      length: delivered ? delivered + 's' : seconds ? model.presentation?.fixedDurationLabel || seconds + 's' : null,
      draft: { prompt, model: model.id, aspect: model.aspects ? project.ratio : null, ...(seconds ? { durationSeconds: seconds } : {}) },
      href: '/app/create?model=' + encodeURIComponent(publicModelId(model.id)) + (seconds ? '&duration=' + seconds + 's' : ''),
    }];
  }).sort((a, b) => a.credits - b.credits);
}

// A slider choice must quote the whole project, even when a later shot is
// longer than the prompt limit of the model that can price this one.
export function clipLengths(models, project, index, reference) {
  const perShot = project.scenes.map((_,i) =>
    new Set(motionOffers(models,project,i,'video',reference).map(offer=>offer.id)));
  if (!perShot[index]?.size) return [];
  const eligible = models.filter(model => perShot.every(ids => ids.has(model?.id)));
  const lengths = eligible.flatMap(model => model.durations.map(n => outputLength(model, n)));
  return [...new Set(lengths.filter(Boolean))].sort((a,b)=>a-b);
}

export function clipSummary(say, count, length) {
  if (count === 1) return length;
  const clips = say('clips', { count, length });
  if (!/^[1-9]\d?s$/.test(length)) return clips;
  return clips + ' = ' + say('modelSeconds', {seconds:count * parseInt(length, 10)});
}

// A starter's preview timing is independent of its generated footage. Assemble
// new clips at their delivered length unless the project already has timed edits.
export function withClipTiming(project, length) {
  const seconds = sceneLengths.find(n => length === n + 's');
  if (!seconds || seconds === project.seconds || project.trim || project.cues?.length || project.words?.length) return project;
  return { ...project, seconds };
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

// Only automatic selection can switch models as the slider moves. Keep
// alternatives at their default length if they cannot quote this duration.
export function motionPricing(models, project, index, kind, reference, choice, clipLength) {
  const base = motionQuote(models, project, index, kind, reference, choice);
  if (kind !== 'video') return {...base, lengths:[], requested:null};
  const pinned = choice && base.selected?.id === choice ? choice : '';
  const eligible = pinned ? models.filter(model => model.id === pinned) : models;
  const lengths = clipLengths(eligible, project, index, reference);
  const requested = lengths.includes(clipLength) ? clipLength : null;
  const quote = requested ? motionQuote(models, project, index, kind, reference, pinned, requested) : base;
  const offers = base.offers.map(item => {
    const offer = quote.offers.find(current => current.id === item.id) || item;
    const model = models.find(current => current.id === item.id);
    const available = model.durations.map(seconds => outputLength(model, seconds)).filter(Boolean);
    return {...offer, available};
  });
  return {...quote, offers, choice:pinned, lengths, requested};
}
