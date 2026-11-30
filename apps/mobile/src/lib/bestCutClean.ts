import type { BestCutPlan } from './bestCutPlan';
import type { Timeline } from './nativeEditorModel';

// Timeline media lengths are in timeline frames; plan ranges are in the plan's own. Trimmed edges under this are not a cut.
const SLACK_SECONDS = 1;

/** True only when nothing was removed: no pause, retake or clip, and every source kept to its full length. */
export function nothingWasCut(plan: BestCutPlan, timeline: Pick<Timeline, 'media' | 'fps'>): boolean {
    if (plan.removedPauses || plan.removedRetakes || plan.removedRepeats || plan.droppedClips || !plan.ranges.length) return false;
    if (plan.warnings.includes('output_limit_reached')) return false;
    const kept = new Map<string, number>();
    for (const range of plan.ranges) kept.set(range.mediaId, (kept.get(range.mediaId) ?? 0) + (range.to - range.from) / plan.fps);
    return [...kept].every(([mediaId, seconds]) => {
        const frames = timeline.media[mediaId]?.frames;
        return !!frames && seconds >= frames / timeline.fps - SLACK_SECONDS;
    });
}
