import { clipCredits, modelAspectRatios } from './tokens.js';
import { outputDurationLabel } from './chatMedia.js';
import { sourceDurationLimit } from './modelPricing.js';

export function videoOptions(model) {
  if (model?.kind !== 'video' || model.declaredDuration === false || model.gated || model.isEdit || model.takesTopic || model.takesPlan || sourceDurationLimit(model)) return [];
  const tiers = model.resolutionTiers;
  const multiplier = tiers?.options?.find(o => o.id === tiers.base)?.multiplier ?? 1;
  const unit = Math.max(model.credits, Math.ceil(model.credits * multiplier - 1e-9));
  if (!Number.isSafeInteger(unit) || unit < 0) return [];
  return (model.durations || []).flatMap(option => {
    if (!Number.isInteger(option) || option < 1 || option > 60) return [];
    const label = outputDurationLabel(model, option);
    const match = /^(\d+)\s*(?:s|sec|seconds?)$/i.exec(label?.trim());
    return match && +match[1] > 0 ? [{ option, seconds: +match[1], credits: clipCredits(unit, option) }] : [];
  });
}

export function matchesVideo(model, draft) {
  const fit = draft?.videoFit;
  return !!fit && fit.id === model?.id && fit.aspect === draft.aspect &&
    (draft.aspect ? modelAspectRatios(model).includes(draft.aspect) : !modelAspectRatios(model).length) &&
    videoOptions(model).some(o => o.option === draft.durationSeconds && o.seconds === fit.seconds && o.credits === fit.credits);
}

const words = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen'];
const count = token => Number(token) || words.indexOf(token);
const ratios = text => [...text.matchAll(/\b(\d{1,4})\s*[:：]\s*(\d{1,4})\b/g)]
  .filter(m => !/(?:at|from|time|timestamp|source|input|clock)\s*$/i.test(text.slice(Math.max(0,m.index-24),m.index)) && !/^0/.test(m[1]) && !/^0/.test(m[2]))
  .map(m => m[1]+':'+m[2]);

function constraints(input) {
  const text = input.slice(0,12000).toLowerCase().replace(/["“][^"”\n]*["”]/g,'');
  const aspects = [...new Set(ratios(text))];
  const shots = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:separate\s+)?(?:shots?|clips?|scenes?)\b/.exec(text);
  const times = [...text.matchAll(/\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen)[ -]*(?:s|secs?|seconds?|secondes?|segundos?)\b/g)].map(m => count(m[1]));
  const each = /\beach\b|per shot|per clip/.test(text);
  const invalid = /\b(?:multi[- ]shot|several shots|storyboard)\b/.test(text) && !shots
    || input.length > 12000 || aspects.length > 1 || times.some(t => !Number.isInteger(t) || t <= 0)
    || /\d\s*(?:-|–|to|or)\s*\d+\s*(?:s\b|sec)|\d\s*(?:mins?|minutes?)\b/.test(text);
  return { invalid, aspect: aspects[0], times, each, shots: shots && count(shots[1]), continuous: /continuous|single (?:clip|video|shot)|one take/.test(text) };
}

export function fitVideo(request, raw, cards, model) {
  const c = constraints(request);
  const options = videoOptions(model);
  const aspects = modelAspectRatios(model);
  const issue = { issue: true, cards: [], requested: [c.aspect || raw[0]?.aspect, ...c.times.map(t => t+'s')].filter(v => typeof v === 'string').join(' · ').slice(0,80),
    choices: [...aspects, ...new Set(options.map(o => o.seconds+'s'))].join(' · ') };
  const n = raw.length;
  const board = n > 1 || c.shots > 1 || raw.some(r => r?.shotCount || r?.shot);
  if (!request || c.invalid || n !== cards.length || !n || !options.length || (c.shots && n !== c.shots)) return issue;
  if (board && (n < 3 || n > 6 || c.continuous || !c.times.length || (c.times.length > 1 && c.times.length !== n))) return issue;
  if (!board && c.times.length > 1) return issue;
  const result = [];
  let total = 0;
  for (let i=0; i<n; i++) {
    const r = raw[i], d = cards[i];
    if (!r || d.model !== model.id || (board && (r.shot !== i+1 || r.shotCount !== n || !Number.isInteger(r.durationSeconds)))) return issue;
    const aspect = c.aspect ?? r.aspect ?? aspects[0] ?? null;
    if ((aspect !== null && !aspects.includes(aspect)) || (i && result[0].aspect !== aspect)) return issue;
    if (ratios(d.prompt).some(a => a !== aspect) || (aspect === '9:16' && /landscape (?:orientation|format)|horizontal (?:video|frame)|widescreen/i.test(d.prompt))
      || (aspect === '16:9' && /portrait orientation|vertical (?:video|frame)/i.test(d.prompt))) return issue;
    const expected = !board || c.each || c.times.length === n ? c.times[i] ?? c.times[0] : undefined;
    if (r.durationSeconds !== undefined && (!Number.isInteger(r.durationSeconds) || (expected && expected !== r.durationSeconds))) return issue;
    const seconds = expected ?? r.durationSeconds ?? options[0].seconds;
    const choice = options.find(o => o.seconds === seconds);
    if (!choice || [...d.prompt.matchAll(/\b(\d+)[ -]*(?:seconds?|secs?|s)\b/gi)].some(m => +m[1] !== seconds)) return issue;
    total += seconds;
    result.push({...d, aspect, durationSeconds: choice.option, credits: choice.credits,
      videoFit: {id:model.id, aspect, seconds, credits:choice.credits}});
  }
  if (board && !c.each && c.times.length === 1 && total !== c.times[0]) return issue;
  return {cards: result};
}
