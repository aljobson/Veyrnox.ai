import { speedRank } from '../../../../app/veyrnox/_lib/measuredModelSpeed.mjs';
import { CLIP_EDIT_MODEL } from './clipEdit';
import { config } from './config';
import { starterModel } from './createOptions';
import type { OneQuestionChoice } from './firstProfile';
import type { t } from './i18n';
import type { CatalogModel } from './media';

export interface FirstRunShowcaseClip {
    readonly id: string;
    /** What the clip shows, read out with the play button. */
    readonly hintKey: Parameters<typeof t>[0];
    readonly video: string;
    readonly poster: string | null;
    /** The models that made what the clip shows, by the app's own ids. Their prices are the price on the clip; with none, no price is shown. */
    readonly modelIds: readonly string[];
    readonly goalChoice?: OneQuestionChoice;
    readonly isEllis?: boolean;
}

// One silent film for each answer, showing that answer being used. On 2 January 2027 the owner asked for these in place of
// the six clips locked on 19 December 2026, which showed finished effects. scripts/onboarding-films draws them, and the
// website plays the same files (app/veyrnox/_lib/firstRunSamples.js). Publishing comes last and is not tied to a goal.
export const FIRST_RUN_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = [
    {
        id: 'create-a-video',
        hintKey: 'onboarding.intro.sampleVideo',
        video: '/film/create-a-video.mp4',
        poster: '/film/create-a-video.jpg',
        modelIds: ['muse-video-2'],
        goalChoice: 'video',
    },
    {
        id: 'create-an-image',
        hintKey: 'onboarding.intro.sampleImage',
        video: '/film/create-an-image.mp4',
        poster: '/film/create-an-image.jpg',
        modelIds: ['nano-banana-pro-grsai'],
        goalChoice: 'image',
    },
    {
        id: 'create-a-song',
        hintKey: 'onboarding.intro.sampleSong',
        video: '/film/create-a-song.mp4',
        poster: '/film/create-a-song.jpg',
        modelIds: [],
        goalChoice: 'audio',
    },
    {
        id: 'edit-a-video',
        hintKey: 'onboarding.intro.sampleEditVideo',
        video: '/film/edit-a-video.mp4',
        poster: '/film/edit-a-video.jpg',
        modelIds: [],
        goalChoice: 'edit-video',
    },
    {
        id: 'edit-music',
        hintKey: 'onboarding.intro.sampleEditMusic',
        video: '/film/edit-music.mp4',
        poster: '/film/edit-music.jpg',
        modelIds: [],
        goalChoice: 'edit-music',
    },
    {
        id: 'publish-a-video',
        hintKey: 'onboarding.intro.samplePublish',
        video: '/film/publish-a-video.mp4',
        poster: '/film/publish-a-video.jpg',
        modelIds: [],
    },
];

// Owner refined the first-run flow on 19 December 2026: "start with 3 and the other 3 on selected screens".
// Question 1 starts with the first three films; the other three appear once their answer is picked.
export const FIRST_RUN_MENU_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = FIRST_RUN_SHOWCASE_CLIPS.slice(0, 3);
export const FIRST_RUN_CLOSING_SHOWCASE_CLIP: FirstRunShowcaseClip = FIRST_RUN_SHOWCASE_CLIPS[FIRST_RUN_SHOWCASE_CLIPS.length - 1];

// Outside first run (hard paywall), Ellis remains the single paywall clip.
export const ELLIS_SHOWCASE_CLIP: FirstRunShowcaseClip = {
    id: 'ellis-dance-trio',
    hintKey: 'paywallOffer.example',
    video: '/examples/ellis-dance-trio.mp4',
    poster: null,
    modelIds: ['nano-banana-pro-edit-grsai', 'kling-3.0-i2v'],
    isEllis: true,
};

export const GOAL_SHOWCASE_CLIP_COUNT = FIRST_RUN_MENU_SHOWCASE_CLIPS.filter(c => c.goalChoice !== undefined).length;
export const GOAL_PREVIEW_CYCLE_MS = 8000; // one whole film

export function clipIndexForGoalChoice(
    choice: OneQuestionChoice | null | undefined,
    clips: readonly FirstRunShowcaseClip[] = FIRST_RUN_SHOWCASE_CLIPS,
): number {
    if (!choice) return -1;
    return clips.findIndex(c => c.goalChoice === choice);
}

export function showcaseClipForGoalChoice(choice: OneQuestionChoice | null | undefined): FirstRunShowcaseClip | null {
    const index = clipIndexForGoalChoice(choice, FIRST_RUN_SHOWCASE_CLIPS);
    return index >= 0 ? FIRST_RUN_SHOWCASE_CLIPS[index] : null;
}

export function showcaseClipById(id: string | null | undefined): FirstRunShowcaseClip | null {
    if (!id) return null;
    return FIRST_RUN_SHOWCASE_CLIPS.find(c => c.id === id) ?? null;
}

export function resolveShowcaseUrl(path: string, base: string = config.apiBase): string {
    return /^https?:\/\//i.test(path) ? path : `${base}${path}`;
}

export function nextShowcaseClipIndex(index: number, total: number = GOAL_SHOWCASE_CLIP_COUNT): number {
    return total > 0 ? (index + 1) % total : 0;
}

export function toolModelForChoice(
    choice: OneQuestionChoice,
    models: readonly CatalogModel[],
): CatalogModel | null {
    if (choice === 'video') {
        const eligible = models.filter(model => starterModel([model], choice));
        const rank = speedRank(eligible);
        return eligible.sort((a, b) =>
            (rank(a) === rank(b) ? 0 : rank(a) - rank(b))
            || a.credits - b.credits
            || (a.name || a.id).localeCompare(b.name || b.id)
            || a.id.localeCompare(b.id))[0] ?? null;
    }
    if (choice === 'image') {
        const preferred = 'flux-2-pro';
        return models.find(m => !m.gated && m.id === preferred && !!starterModel([m], choice))
            ?? starterModel(models, choice);
    }
    if (choice === 'audio') {
        return models.find(m => !m.gated && m.id === 'ace-step-1.5') ?? null;
    }
    if (choice === 'edit-video') {
        return models.find(m => !m.gated && m.id === CLIP_EDIT_MODEL) ?? null;
    }
    return null;
}

export function clipCreditsFor(clip: FirstRunShowcaseClip, models: readonly CatalogModel[]): number | null {
    if (clip.modelIds.length === 0) return null;
    const parts = clip.modelIds.map(id => models.find(m => !m.gated && m.id === id)?.credits ?? 0);
    return parts.every(n => Number.isSafeInteger(n) && n > 0) ? parts.reduce((sum, n) => sum + n, 0) : null;
}
