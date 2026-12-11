import type { ApiClient } from './api';

export type WinsMilestone = {
    readonly key: string;
    readonly reached_at: string | null;
    readonly progress: number;
    readonly target: number;
};

export type WinsPeriod = {
    readonly creations: {
        readonly total: number;
        readonly by_type: { readonly image: number; readonly video: number; readonly audio: number; readonly other: number };
    };
    readonly video_seconds: number;
    readonly credits_used: number;
    readonly posts: number;
};

export type YourWins = {
    readonly ok: true;
    readonly week_start: string;
    readonly week: WinsPeriod;
    readonly all: WinsPeriod;
    readonly milestones: readonly WinsMilestone[];
};

export const nextMilestone = (wins: YourWins): WinsMilestone | null =>
    wins.milestones.find((milestone) => !milestone.reached_at) ?? null;

export async function fetchYourWins(api: ApiClient): Promise<YourWins | null> {
    try {
        const result = await api.request<YourWins>('/api/v1/wins');
        return result?.ok === true ? result : null;
    } catch {
        return null;
    }
}
