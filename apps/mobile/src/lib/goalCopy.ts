// Which words a screen uses for what the person came to make. Only image, video and audio have their own wording;
// every other goal, or no answer, keeps the general wording.
import type { StoredFirstGoal } from './firstGoal';

export type CopyKind = 'image' | 'video' | 'audio';

export function copyKindForGoal(goal: StoredFirstGoal | null | undefined): CopyKind | null {
    return goal === 'image' || goal === 'video' || goal === 'audio' ? goal : null;
}

const JOB_KINDS: Readonly<Record<string, CopyKind>> = {
    image: 'image', video: 'video', audio: 'audio', speech: 'audio', music: 'audio', sound: 'audio',
};

export function copyKindForJob(kind: string | null | undefined): CopyKind | null {
    return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(JOB_KINDS, kind) ? JOB_KINDS[kind] : null;
}

export const PAYWALL_TITLE_KEYS = {
    image: 'credits.hardPaywall.titleImage', video: 'credits.hardPaywall.titleVideo', audio: 'credits.hardPaywall.titleAudio',
} as const satisfies Record<CopyKind, string>;

export const PRIMER_PREVIEW_TITLE_KEYS = {
    image: 'onboarding.notifications.previewTitleImage',
    video: 'onboarding.notifications.previewTitleVideo',
    audio: 'onboarding.notifications.previewTitleAudio',
} as const satisfies Record<CopyKind, string>;
