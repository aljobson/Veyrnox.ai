import { speedRank } from '../../../../app/veyrnox/_lib/measuredModelSpeed.mjs';
import { useEffect, useState } from 'react';
import { subscribeCacheUser } from './appCache';
import { CLIP_EDIT_MODEL } from './clipEdit';
import { config } from './config';
import { starterModel } from './createOptions';
import type { OneQuestionChoice } from './firstProfile';
import type { t } from './i18n';
import { estimateCredits, type CatalogModel } from './media';

export interface FirstRunShowcaseClip {
    readonly id: string;
    readonly titleKey: Parameters<typeof t>[0];
    readonly video: string;
    readonly poster: string | null;
    readonly modelIds: readonly string[];
    readonly goalChoice?: OneQuestionChoice;
    readonly isEllis?: boolean;
    /** Square or portrait sources need 'contain'; 'cover' crops the top of the frame (the head). */
    readonly fit?: 'cover' | 'contain';
    /** The video file has an audio track, so the preview offers a sound button. It always starts muted. */
    readonly hasSound?: boolean;
}

// Owner locked the six first-run showcase clips on 19 December 2026:
// the five Build 88 goal clips (Create a video, Create an image, Create a Song, Edit a video,
// Edit music) plus Chanel Dance from the live catalog (last, not tied to a goal).
export const FIRST_RUN_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = [
    {
        id: 'viral-modern-montage',
        titleKey: 'paywallOffer.clip.modernMontage',
        video: '/showcase/viral-modern-montage.mp4',
        poster: '/showcase/viral-modern-montage.jpg',
        modelIds: ['veo-3.1-lite-kie'],
        goalChoice: 'video',
    },
    {
        id: 'viral-flash-comic',
        titleKey: 'paywallOffer.clip.flashComic',
        video: '/showcase/viral-flash-comic.mp4',
        poster: '/showcase/viral-flash-comic.jpg',
        modelIds: ['flux-2-pro'],
        goalChoice: 'image',
    },
    {
        id: 'creator-community-nightlife-dj-set',
        titleKey: 'paywallOffer.clip.nightlifeDjSet',
        video: '/showcase/creator-community-nightlife-dj-set.mp4',
        poster: '/showcase/creator-community-nightlife-dj-set.jpg',
        modelIds: ['ace-step-1.5'],
        goalChoice: 'audio',
    },
    {
        id: 'creator-edit-the-sky',
        titleKey: 'paywallOffer.clip.editTheSky',
        video: '/showcase/creator-edit-the-sky.mp4',
        poster: '/showcase/creator-edit-the-sky.jpg',
        modelIds: [CLIP_EDIT_MODEL],
        goalChoice: 'edit-video',
    },
    {
        id: 'creator-community-music-video-duo',
        titleKey: 'paywallOffer.clip.musicVideoDuo',
        video: '/showcase/creator-community-music-video-duo.mp4',
        poster: '/showcase/creator-community-music-video-duo.jpg',
        modelIds: [],
        goalChoice: 'edit-music',
    },
    {
        id: 'kling:3:36:chanel_dance',
        titleKey: 'paywallOffer.clip.chanelDance',
        video: 'https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_video/chanel_dance.mp4',
        poster: 'https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_cover/chanel_dance.jpeg',
        modelIds: [],
        fit: 'contain',
        hasSound: true,
    },
];

// Owner refined the first-run flow on 19 December 2026: "start with 3 and the other 3 on selected screens".
// Question 1 starts with the first three goal clips (Create a video, Create an image, Create a Song);
// the remaining three appear on their selected screens (Edit a video -> Edit the Sky,
// Edit music -> Music Video Duo, Publish something / last screen -> Chanel Dance).
export const FIRST_RUN_MENU_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = FIRST_RUN_SHOWCASE_CLIPS.slice(0, 3);
export const FIRST_RUN_CLOSING_SHOWCASE_CLIP: FirstRunShowcaseClip = FIRST_RUN_SHOWCASE_CLIPS[FIRST_RUN_SHOWCASE_CLIPS.length - 1];

// Outside first run (hard paywall), Ellis remains the single paywall clip.
export const ELLIS_SHOWCASE_CLIP: FirstRunShowcaseClip = {
    id: 'ellis-dance-trio',
    titleKey: 'paywallOffer.example',
    video: '/examples/ellis-dance-trio.mp4',
    poster: null,
    modelIds: ['nano-banana-pro-edit-grsai', 'kling-3.0-i2v'],
    isEllis: true,
};

export const GOAL_SHOWCASE_CLIP_COUNT = FIRST_RUN_MENU_SHOWCASE_CLIPS.filter(c => c.goalChoice !== undefined).length;
export const GOAL_PREVIEW_CYCLE_MS = 5000;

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

export function clipCreditsFor(
    clip: FirstRunShowcaseClip,
    models: readonly CatalogModel[],
    liveTemplateCredits: Readonly<Record<string, number>> = {},
): number | null {
    const direct = liveTemplateCredits[clip.id];
    if (Number.isSafeInteger(direct) && direct > 0) return direct;
    if (clip.goalChoice) {
        const toolModel = toolModelForChoice(clip.goalChoice, models);
        if (!toolModel || !Number.isSafeInteger(toolModel.credits) || toolModel.credits <= 0) return null;
        const price = estimateCredits(toolModel, toolModel.durations[0] ?? null);
        return Number.isSafeInteger(price) && price > 0 ? price : null;
    }
    if (clip.modelIds.length === 0) return null;
    const parts = clip.modelIds.map(id => models.find(m => !m.gated && m.id === id)?.credits ?? 0);
    return parts.every(n => Number.isSafeInteger(n) && n > 0) ? parts.reduce((sum, n) => sum + n, 0) : null;
}

type CreditSnapshot = { credits: Record<string, number>; expires: number };
let templateCreditsRequest: Promise<CreditSnapshot> | undefined;
export function clearFirstRunShowcaseCredits() {
    templateCreditsRequest = undefined;
}
subscribeCacheUser(clearFirstRunShowcaseCredits);

async function fetchFirstRunTemplateCredits(): Promise<Record<string, number>> {
    if (typeof fetch !== 'function') return {};
    const out: Record<string, number> = {};
    const res = await fetch(`${config.apiBase}/api/template-catalog?provider=kling&page=3&page_size=50`).catch(() => null);
    if (res?.ok) {
        const body = (await res.json().catch(() => null)) as { templates?: { catalogId?: string; id?: string; credits?: number }[] } | null;
        const chanel = body?.templates?.find(item => item.catalogId === 'kling:3:36:chanel_dance' || item.id === 'chanel_dance');
        if (chanel && Number.isSafeInteger(chanel.credits) && (chanel.credits ?? 0) > 0) {
            out['kling:3:36:chanel_dance'] = chanel.credits!;
        }
    }
    return out;
}

export function useFirstRunShowcaseCredits(enabled: boolean): Record<string, number> {
    const [credits, setCredits] = useState<Record<string, number>>({});
    useEffect(() => {
        if (!enabled) { setCredits({}); return; }
        let live = true;
        let timer: ReturnType<typeof setTimeout>;
        const stop = subscribeCacheUser(() => { live = false; setCredits({}); });
        templateCreditsRequest ??= fetchFirstRunTemplateCredits()
            .then(found => ({ credits: found, expires: Date.now() + 300_000 }))
            .catch(() => ({ credits: {}, expires: 0 }));
        void templateCreditsRequest.then(result => {
            const remaining = result.expires - Date.now();
            if (!live || remaining <= 0) return;
            setCredits(result.credits);
            timer = setTimeout(() => setCredits({}), remaining);
        }).catch(() => { if (live) setCredits({}); });
        return () => { live = false; stop(); clearTimeout(timer); };
    }, [enabled]);
    return enabled ? credits : {};
}
