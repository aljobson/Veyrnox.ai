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
    return match && +match[1] > 0 ? [{ option, seconds: +match[1], credits: clipCredits(unit, option, model.id) }] : [];
  });
}

export function matchesVideo(model, draft) {
  const fit = draft?.videoFit;
  return !!fit && fit.id === model?.id && fit.aspect === draft.aspect &&
    (draft.aspect ? modelAspectRatios(model).includes(draft.aspect) : !modelAspectRatios(model).length) &&
    videoOptions(model).some(o => o.option === draft.durationSeconds && o.seconds === fit.seconds && o.credits === fit.credits);
}

const words = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const number = text => /^\d/.test(text) ? Number(text) : words.indexOf(text);
const units = /([0-9]{1,6}(?:[.,][0-9]{1,6})?|[a-z]{1,18})[ -]*(?:seconds?|secs?|secondes?|segundos?|seg|sekunden?|sekündig(?:e|es|er|en)?|sek|секунд(?:ы|у|а)?|сек|с|ثواني|ثوانٍ?|ثانية|ثانيتين|ث|सेकंड|सेकेंड|s)(?![\p{L}\p{N}])|(\d{1,6}(?:\.\d{1,6})?)\s*(?:秒間?|초)/giu;
const normalized = input => input.slice(0,12000).normalize('NFKC').toLowerCase()
  .replace(/[٠-٩۰-۹०-९]/g, ch => String(ch.charCodeAt(0) - (ch >= '०' ? 2406 : ch >= '۰' ? 1776 : 1632)))
  .replace(/["“][^"”\n]*["”]/g, '');
// Consume each time or format once before counting outputs.
function constraints(input, description = false) {
  const aspects = new Set(), times = [], totals = [];
  let invalid = input.length > 12000, each = false;
  let text = normalized(input);
  if (description) text = text.split(/(?<=[.!?])\s+|\n/).filter(line => {
    const trimmed = line.trim();
    return !/^(?:you|i|we) (?:can|could) also\b/.test(trimmed) && !/(?:to render|render time)\b/.test(trimmed);
  }).join(' ');
  text = text.replace(/\b(\d{1,4})\s*:\s*(\d{1,4})\b/g, (span, left, right, index) => {
    const before = text.slice(Math.max(0,index-48),index);
    if (/\b(?:timestamp|source|input|clock)(?: at)?\s*$/.test(before)) return ' ';
    if (/^0/.test(left) || /\b(?:lasting|duration|length|lasts|runtime)\s*(?:of|:)?\s*$/.test(before)) {
      if (+right >= 60 || text[index+span.length] === ':' || /\b(?:at|from)\s*$/.test(before)) invalid = true;
      return String(+left*60 + +right)+' seconds ';
    }
    aspects.add(left+':'+right);
    return ' ';
  });
  if (/\bvertical\b|\bin portrait\b|\bportrait (?:video|format|orientation|clip|frame|mode)\b/.test(text)) aspects.add('9:16');
  if (/\b(?:horizontal|widescreen)\b|\blandscape (?:video|format|orientation|clip|frame|mode)\b|\bin landscape\b/.test(text)) aspects.add('16:9');
  const counts = text.replace(units, (span, latin, east, index) => {
    const token = latin || east;
    if (!/^\d/.test(token) && !words.includes(token)) return span;
    const before = text.slice(Math.max(0,index-40),index), after = text.slice(index+span.length,index+span.length+32);
    if (description && /\b(?:first|last|after|at)\s*$/.test(before)) return ' ';
    const value = number(token.replace(',','.'));
    if (/^\s*(?:in )?total\b/.test(after) || /\btotal(?: duration)?\s*(?:of|:)?\s*$/.test(before)) totals.push(value);
    else {
      each ||= /^\s*(?:each\b|per (?:shot|clip|scene|video)\b)/.test(after) || /\beach (?:shot|clip|scene|video)(?: lasts)?\s*$/.test(before);
      times.push(value);
    }
    return ' ';
  }).replace(/\s+/g,' ');
  const shots = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:separate )?(?:shots?|clips?|scenes?|videos?)\b/.exec(counts);
  invalid ||= aspects.size > 1 || [...times,...totals].some(t => !Number.isInteger(t) || t <= 0)
    || /\d\s*(?:-|–|to|or)\s*\d+\s*(?:s\b|sec|seg|sek|秒|초)|\b(?:mins?|minut(?:e|o|a)s?)\b|минут|دقيق|मिनट|(?:\d+|一|한)\s*[分분]/.test(text)
    || (!times.length && !totals.length && /\b(?:duration|lasting|seconds?(?! before)|secondes?|segundos?|sekunden?)\b|секунд|ثوان|ثانية|सेकंड/.test(counts));
  if (!times.length && totals.length) times.push(totals[0]);
  return { invalid, aspect: [...aspects][0], times, totals, each, shots: shots && number(shots[1]),
    multi: /\b(?:multi[- ]shot|several shots|storyboard|shots|clips|scenes)\b/.test(text),
    continuous: /continuous|\b(?:one|single|a|1) (?:clip|video)\b|one take/.test(counts) };
}

export function fitVideo(request, raw, cards, model, prose) {
  const c = constraints(request), visible = constraints(prose,true);
  const options = videoOptions(model), aspects = modelAspectRatios(model);
  const refuse = (reason, aspect = c.aspect ?? raw[0]?.aspect) => ({
    issue: reason, cards: [], prompts: cards.map(d => d.prompt),
    requested: [aspect, ...c.times.map(t => t+'s')].filter(v => typeof v === 'string').join(' · ').slice(0,80),
    choices: [...aspects, ...new Set(options.map(o => o.seconds+'s'))].join(' · '),
  });
  const n = raw.length;
  if (!model || !options.length) return refuse('unavailable');
  if (!request || c.invalid || visible.invalid) return refuse('clarify');
  if (!n || n !== cards.length || raw.some(r => !r)) return refuse('order');
  const board = n > 1;
  if ((board && (n < 3 || n > 6 || c.continuous || c.shots !== n)) || (c.shots && n !== c.shots)
    || (visible.shots && visible.shots !== n) || (!board && (visible.multi || c.multi || raw[0].shot || raw[0].shotCount))) return refuse('order');
  if ((board && !c.times.length) || (c.times.length > 1 && c.times.length !== n)) return refuse('clarify');
  const result = [];
  let total = 0;
  for (let i=0; i<n; i++) {
    const r = raw[i], d = cards[i], prompt = constraints(d.prompt,true);
    if (d.model !== model.id || (board && (r.shot !== i+1 || r.shotCount !== n))) return refuse('order');
    const aspect = c.aspect ?? r.aspect ?? aspects[0] ?? null;
    if ((aspect !== null && !aspects.includes(aspect)) || (i && result[0].aspect !== aspect)
      || (visible.aspect && visible.aspect !== aspect) || (prompt.aspect && prompt.aspect !== aspect)
      || (aspect === '9:16' && /^landscape[.!]?$/i.test(d.prompt.trim()))) return refuse('format');
    const expected = !board || c.each || c.times.length === n ? c.times[i] ?? c.times[0] : undefined;
    if (prompt.invalid || (board && !Number.isInteger(r.durationSeconds))) return refuse('clarify');
    if (r.durationSeconds !== undefined && (!Number.isInteger(r.durationSeconds) || (expected && expected !== r.durationSeconds))) return refuse('length');
    const seconds = expected ?? r.durationSeconds ?? options[0].seconds;
    const choice = options.find(o => o.seconds === seconds);
    if (!choice || prompt.times.some(t => t !== seconds)) return refuse('length');
    total += seconds;
    result.push({...d, aspect, durationSeconds: choice.option, credits: choice.credits,
      videoFit: {id:model.id, aspect, seconds, credits:choice.credits}});
  }
  if ([...c.totals,...visible.totals].some(t => t !== total)) return refuse('length');
  if (board && !c.each && c.times.length === 1 && total !== c.times[0]) return refuse('length');
  if (visible.times.length) {
    const stated = visible.times;
    const valid = stated.length === 1 ? visible.each ? result.every(d => d.videoFit.seconds === stated[0]) : total === stated[0]
      : stated.length === n && result.every((d,i) => d.videoFit.seconds === stated[i]);
    if (!valid) return refuse('length');
  }
  return {cards: result};
}
