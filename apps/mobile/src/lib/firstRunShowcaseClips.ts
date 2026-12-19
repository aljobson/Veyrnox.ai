import { useEffect, useState } from 'react';
import { subscribeCacheUser } from './appCache';
import { config } from './config';
import type { CatalogModel } from './media';

export interface FirstRunShowcaseClip {
    readonly id: string;
    readonly title: string;
    readonly video: string;
    readonly poster: string | null;
    readonly modelIds: readonly string[];
    readonly isEllis?: boolean;
}

// Owner replaced the 17 December 2026 Ellis-only first-run choice on 19 December 2026:
// first run now shows all showcase example clips from the live catalog (Nightlife DJ Set,
// Studio Rap Duo, Cartoon Sketch, Chanel Dance) alongside Ellis.
export const FIRST_RUN_SHOWCASE_CLIPS: readonly FirstRunShowcaseClip[] = [
    {
        id: 'community-nightlife-dj-set',
        title: 'Nightlife DJ Set',
        video: '/showcase/creator-community-nightlife-dj-set.mp4',
        poster: '/showcase/creator-community-nightlife-dj-set.jpg',
        modelIds: ['kling-3.0-i2v'],
    },
    {
        id: 'creator-studio-rap-duo',
        title: 'Studio Rap Duo',
        video: '/showcase/creator-studio-rap-duo.mp4',
        poster: '/showcase/creator-studio-rap-duo.webp',
        modelIds: ['kling-3.0-i2v'],
    },
    {
        id: 'creator-community-costume-basketball-swap',
        title: 'Cartoon Sketch',
        video: '/showcase/creator-community-costume-basketball-swap.mp4',
        poster: '/showcase/creator-community-costume-basketball-swap.jpg',
        modelIds: ['kling-3.0-i2v'],
    },
    {
        id: 'kling:3:36:chanel_dance',
        title: 'Chanel Dance',
        video: 'https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_video/chanel_dance.mp4',
        poster: 'https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_cover/chanel_dance.jpeg',
        modelIds: [],
    },
    {
        id: 'ellis-dance-trio',
        title: 'Ellis',
        video: '/examples/ellis-dance-trio.mp4',
        poster: null,
        modelIds: ['nano-banana-pro-edit', 'kling-3.0-i2v'],
        isEllis: true,
    },
];

export const ELLIS_SHOWCASE_CLIP = FIRST_RUN_SHOWCASE_CLIPS[FIRST_RUN_SHOWCASE_CLIPS.length - 1];
export const GOAL_PREVIEW_CYCLE_MS = 5000;

export function resolveShowcaseUrl(path: string, base: string = config.apiBase): string {
    return /^https?:\/\//i.test(path) ? path : `${base}${path}`;
}

export function nextShowcaseClipIndex(index: number, total: number = FIRST_RUN_SHOWCASE_CLIPS.length): number {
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
