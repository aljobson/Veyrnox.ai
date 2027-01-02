import { ApiError } from './api';
import { BEST_CUT_MAX_SECONDS, bestCutSizeProblem, type BestCutClip } from './bestCutFlow';
import { t } from './i18n';
import { speechMessage } from './speechAnalysis';

/** A clip AI Edit leaves out, and why, in words the person can act on. */
export type SkippedClip = { name: string; reason: string; picked?: boolean };
/** What is still left out after clips were added: not the refusals of an earlier pick, nor a clip that is now in. */
export const stillSkipped = (skipped: readonly SkippedClip[], added: readonly string[]): SkippedClip[] =>
    skipped.filter(item => !item.picked && !added.includes(item.name));

export const durationProblem = (seconds: number | null | undefined): ApiError | null =>
    !seconds ? new ApiError(400, 'source_unreadable')
        : seconds < .5 ? new ApiError(400, 'source_too_short')
            : seconds > BEST_CUT_MAX_SECONDS ? new ApiError(400, 'source_too_long') : null;

export function bestCutReason(error: unknown): string {
    const code = error instanceof ApiError ? error.code : '';
    return code === 'source_too_long' ? t('bestCut.tooLong') : code === 'source_too_short' ? t('bestCut.tooShort') : speechMessage(error);
}
/** A refusal that belongs to one clip starts with the name of that clip. */
export function bestCutMessage(error: unknown): string {
    const clip = error instanceof ApiError ? error.body.clip : undefined;
    return typeof clip === 'string' && clip ? `${clip}: ${bestCutReason(error)}` : bestCutReason(error);
}
/** What stops these clips from being sent at all, known on the phone before anything is uploaded or charged. */
export function bestCutBlocker(clips: readonly BestCutClip[]): string | null {
    for (const clip of clips) {
        const problem = durationProblem(clip.duration) ?? (clip.source ? null : bestCutSizeProblem(clip.file?.size));
        if (problem) return `${clip.media.name}: ${bestCutReason(problem)}`;
    }
    return clips.reduce((sum, clip) => sum + clip.duration, 0) > BEST_CUT_MAX_SECONDS ? t('bestCut.totalTooLong') : null;
}
