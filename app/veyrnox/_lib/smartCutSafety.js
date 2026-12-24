import { SmartCutPlanError } from './smartCutAnalysis.js';

export const SMART_CUT_MIN_KEPT_RATIO = 0.25;
export const SMART_CUT_MIN_SPEECH_RATIO = 0.9;
const tenth = value => Math.round(value * 10) / 10;
// Review metadata stays out of the public/golden plan contract. Both clients keep the live plan
// object until Apply; swaps carry this context forward without changing any existing plan fields.
const omissionsForPlan = new WeakMap();

function union(spans) {
  const result = [];
  for (const span of spans.filter(s => s.end > s.start).sort((a, b) => a.start - b.start)) {
    const previous = result.at(-1);
    if (previous && span.start <= previous.end) previous.end = Math.max(previous.end, span.end);
    else result.push({ start: span.start, end: span.end });
  }
  return result;
}
const length = spans => union(spans).reduce((sum, span) => sum + span.end - span.start, 0);
const intersections = (spans, start, end) => spans.map(s => ({ start: Math.max(start, s.start), end: Math.min(end, s.end) })).filter(s => s.end > s.start);

/** Union-subtract deliberate omissions per retained take, then cap at the output budget. */
export function updateKeptLittleWarning(plan, deliberateOmissions = omissionsForPlan.get(plan) || [], previousPlan = null) {
  if (previousPlan) deliberateOmissions = omissionsForPlan.get(previousPlan) || deliberateOmissions;
  let eligible = 0;
  for (const take of plan.takes) {
    const kept = plan.segments.filter(s => s.takeId === take.id);
    if (!kept.length) continue;
    const omitted = union(intersections(deliberateOmissions.filter(s => s.takeId === take.id), take.rangeStart, take.rangeEnd));
    // A swapped-in alternative is no longer omitted. Padding must not subtract a retained word.
    const restored = omitted.flatMap(s => intersections(kept, s.start, s.end));
    eligible += Math.max(0, take.rangeEnd - take.rangeStart - length(omitted) + length(restored));
  }
  const sourceSeconds = Math.min(60, eligible);
  const keptSeconds = plan.segments.reduce((sum, s) => sum + s.end - s.start, 0);
  const needsKeptLittleConfirm = sourceSeconds > 0 && keptSeconds / sourceSeconds < SMART_CUT_MIN_KEPT_RATIO;
  const warningDetails = (plan.warningDetails || []).filter(w => w.code !== 'kept_little');
  if (needsKeptLittleConfirm) warningDetails.push({ code: 'kept_little', parameters: { keptSeconds: tenth(keptSeconds), sourceSeconds: tenth(sourceSeconds) } });
  const next = { ...plan, warningDetails, warnings: warningDetails.map(w => w.code), needsKeptLittleConfirm };
  omissionsForPlan.set(next, deliberateOmissions);
  return next;
}


/** Check word time, not padded group duration; output/segment-limit omissions are intentional. */
export function assertSpeechRetention(candidateGroups, segments, limitOmissions = []) {
  let intended = 0, kept = 0;
  const seen = new Set();
  for (const group of candidateGroups) for (const word of group.entries) {
    const key = `${group.takeId}:${word.start}:${word.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const omitted = limitOmissions.filter(g => g.takeId === group.takeId).flatMap(g => g.entries);
    if (omitted.some(w => w.start === word.start && w.end === word.end)) continue;
    intended += word.end - word.start;
    kept += length(intersections(segments.filter(s => s.takeId === group.takeId), word.start, word.end));
  }
  if (intended > 0 && kept / intended < SMART_CUT_MIN_SPEECH_RATIO) throw new SmartCutPlanError(
    'speech_dropped', 'Smart Cut could not keep the speech safely.', { keptSeconds: tenth(kept), sourceSeconds: tenth(intended) },
  );
}
