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

const words = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const number = text => /^\d/.test(text) ? Number(text) : words.indexOf(text);
const units = /([0-9]{1,6}(?:[.,][0-9]{1,6})?|[a-z]{1,18})[ -]*(?:seconds?|secs?|secondes?|segundos?|sekunden?|секунд(?:ы|у|а)?|сек|с|ثواني|ثوانٍ?|ثانية|ثانيتين|ث|सेकंड|सेकेंड|s)(?![\p{L}\p{N}])|(\d{1,6}(?:\.\d{1,6})?)\s*(?:秒間?|초)/giu;
const normalized = input => input.slice(0,12000).normalize('NFKC').toLowerCase()
  .replace(/[٠-٩۰-۹०-९]/g, ch => String(ch.charCodeAt(0) - (ch >= '०' ? 2406 : ch >= '۰' ? 1776 : 1632)))
  .replace(/["“][^"”\n]*["”]/g, '');
function constraints(input) {
  const text = normalized(input);
  const aspects = new Set(), times = [];
  let invalid = input.length > 12000;
  for (const m of text.matchAll(/\b(\d{1,4})\s*:\s*(\d{1,4})\b/g)) {
    const before = text.slice(Math.max(0,m.index-40),m.index);
    if (/\b(?:time|timestamp|source|input|clock)\s*$/.test(before)) continue;
    if (/\b(?:at|from)\s*$/.test(before) && /^0/.test(m[1])) continue;
    if (/\b(?:lasting|duration|length|lasts|runtime)\s*(?:of|:)?\s*$/.test(before) || /^0/.test(m[1])) {
      if (+m[2] >= 60 || text[m.index+m[0].length] === ':') invalid = true;
      times.push(+m[1]*60 + +m[2]);
    } else aspects.add(m[1]+':'+m[2]);
  }
  if (/\bvertical\b|\bportrait (?:video|format|orientation|clip|frame|mode)\b/.test(text)) aspects.add('9:16');
  if (/\b(?:horizontal|widescreen)\b|\blandscape(?: (?:video|format|orientation|clip|frame|mode)|(?=\s*(?:$|[,!.])))\b|\bin landscape\b/.test(text)) aspects.add('16:9');
  const shots = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:separate\s+)?(?:shots?|clips?|scenes?|videos?)\b/.exec(text);
  for (const m of text.matchAll(units)) {
    const token = m[1] || m[2];
    if (!/^\d/.test(token) && !words.includes(token)) continue;
    times.push(number(token.replace(',','.')));
  }
  const each = /\beach\b|per (?:shot|clip|scene)/.test(text);
  invalid ||= aspects.size > 1 || times.some(t => !Number.isInteger(t) || t <= 0)
    || /\d\s*(?:-|–|to|or)\s*\d+\s*(?:s\b|sec)|\d\s*(?:mins?|minutes?)\b/.test(text)
    || (!times.length && /\b(?:seconds?|secondes?|segundos?|sekunden?|duration|lasting)\b|секунд|ثوان|ثانية|秒|초|सेकंड/.test(text));
  return { invalid, aspect: [...aspects][0], times, each, shots: shots && number(shots[1]),
    multi: /\b(?:multi[- ]shot|several shots|storyboard|shots|clips|scenes)\b/.test(text),
    continuous: /continuous|\b(?:one|single|a) (?:\d+[ -]seconds? )?(?:clip|video)|one take/.test(text) };
}

export function fitVideo(request, raw, cards, model, prose) {
  const c = constraints(request), visible = constraints(prose);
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
    const r = raw[i], d = cards[i], prompt = constraints(d.prompt);
    if (d.model !== model.id || (board && (r.shot !== i+1 || r.shotCount !== n))) return refuse('order');
    const aspect = c.aspect ?? r.aspect ?? aspects[0] ?? null;
    if ((aspect !== null && !aspects.includes(aspect)) || (i && result[0].aspect !== aspect)
      || (visible.aspect && visible.aspect !== aspect) || (prompt.aspect && prompt.aspect !== aspect)
      || (aspect === '9:16' && /\blandscape\s*(?:[,.!]|$)/i.test(d.prompt))) return refuse('format');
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
  if (board && !c.each && c.times.length === 1 && total !== c.times[0]) return refuse('length');
  if (visible.times.length) {
    const stated = visible.times;
    const valid = stated.length === 1 ? visible.each ? result.every(d => d.videoFit.seconds === stated[0]) : total === stated[0]
      : stated.length === n && result.every((d,i) => d.videoFit.seconds === stated[i]);
    if (!valid) return refuse('length');
  }
  return {cards: result};
}
