import { useEffect, useState } from 'react';
import { subscribeCacheUser } from './appCache';
import { config } from './config';
import type { OneQuestionChoice } from './firstProfile';
import type { CatalogModel } from './media';

export interface FirstRunShowcaseClip {
    readonly id: string;
    readonly title: string;
    readonly video: string;
    readonly poster: string | null;
    readonly modelIds: readonly string[];
    readonly goalChoice?: OneQuestionChoice;
    readonly isEllis?: boolean;
}

// Owner locked the six first-run showcase clips on 19 December 2026:
// the five Build 88 goal clips (Create a video, Create an image, Create a Song, Edit a video,
// Edit music) plus Chanel Dance from the live catalog (last, not tied to a goal).
export const FIRST_RUN_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = [
    {
        id: 'viral-modern-montage',
        title: 'Modern Montage',
        video: '/showcase/viral-modern-montage.mp4',
        poster: '/showcase/viral-modern-montage.jpg',
        modelIds: ['kling-3.0-i2v'],
        goalChoice: 'video',
    },
    {
        id: 'viral-flash-comic',
        title: 'Flash Comic',
        video: '/showcase/viral-flash-comic.mp4',
        poster: '/showcase/viral-flash-comic.jpg',
        modelIds: ['kling-3.0-i2v'],
        goalChoice: 'image',
    },
    {
        id: 'creator-community-nightlife-dj-set',
        title: 'Nightlife DJ Set',
        video: '/showcase/creator-community-nightlife-dj-set.mp4',
        poster: '/showcase/creator-community-nightlife-dj-set.jpg',
        modelIds: ['kling-3.0-i2v'],
        goalChoice: 'audio',
    },
    {
        id: 'creator-edit-the-sky',
        title: 'Edit the Sky',
        video: '/showcase/creator-edit-the-sky.mp4',
        poster: '/showcase/creator-edit-the-sky.jpg',
        modelIds: ['kling-3.0-i2v'],
        goalChoice: 'edit-video',
    },
    {
        id: 'creator-community-music-video-duo',
        title: 'Music Video Duo',
        video: '/showcase/creator-community-music-video-duo.mp4',
        poster: '/showcase/creator-community-music-video-duo.jpg',
        modelIds: ['kling-3.0-i2v'],
        goalChoice: 'edit-music',
    },
    {
        id: 'kling:3:36:chanel_dance',
        title: 'Chanel Dance',
        video: 'https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_video/chanel_dance.mp4',
        poster: 'https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_cover/chanel_dance.jpeg',
        modelIds: [],
    },
];

// Owner refined the first-run menu on 19 December 2026 to show only the first three
// locked goal clips (Create a video, Create an image, Create a Song). All six clips stay
// defined in FIRST_RUN_SHOWCASE_CLIPS above so the remaining three can return later.
export const FIRST_RUN_MENU_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = FIRST_RUN_SHOWCASE_CLIPS.slice(0, 3);

// Outside first run (hard paywall), Ellis remains the single paywall clip.
export const ELLIS_SHOWCASE_CLIP: FirstRunShowcaseClip = {
    id: 'ellis-dance-trio',
    title: 'Ellis',
    video: '/examples/ellis-dance-trio.mp4',
    poster: null,
    modelIds: ['nano-banana-pro-edit', 'kling-3.0-i2v'],
    isEllis: true,
};

export const GOAL_SHOWCASE_CLIP_COUNT = FIRST_RUN_MENU_SHOWCASE_CLIPS.filter(c => c.goalChoice !== undefined).length;
export const GOAL_PREVIEW_CYCLE_MS = 5000;

export function clipIndexForGoalChoice(
    choice: OneQuestionChoice | null | undefined,
    clips: readonly FirstRunShowcaseClip[] = FIRST_RUN_MENU_SHOWCASE_CLIPS,
): number {
    if (!choice) return -1;
    return clips.findIndex(c => c.goalChoice === choice);
}

export function resolveShowcaseUrl(path: string, base: string = config.apiBase): string {
    return /^https?:\/\//i.test(path) ? path : `${base}${path}`;
}

export function nextShowcaseClipIndex(index: number, total: number = GOAL_SHOWCASE_CLIP_COUNT): number {
    return total > 0 ? (index + 1) % total : 0;
}

export function clipCreditsFor(
    clip: FirstRunShowcaseClip,
    models: readonly CatalogModel[],
    liveTemplateCredits: Readonly<Record<string, number>> = {},
): number | null {
    const direct = liveTemplateCredits[clip.id];
    if (Number.isSafeInteger(direct) && direct > 0) return direct;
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
