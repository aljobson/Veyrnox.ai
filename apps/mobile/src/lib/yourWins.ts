import type { ApiClient } from './api';
import { getCacheUser, appCache, subscribeCacheUser } from './appCache';
import type { CachePolicy } from './cache';
export const YOUR_WINS_ENABLED = process.env.EXPO_PUBLIC_YOUR_WINS_ENABLED === 'true';
export type MilestoneKey = 'first_image' | 'first_video' | 'creations_10' | 'creations_50' | 'first_post' | 'first_cinema_upload' | 'streak_7';
export type WinsMilestone = { key: MilestoneKey; reached_at: string | null; progress: number; target: number };
export type WinsEditing = { projects_edited: number | null; exports_rendered: number | null; exported_ms: number | null; pauses_trimmed_ms: number | null };
export type WinsModelRow = { model_id: string | null; name: string | null; kind: string | null; creations: number | null; credits_net: number | null };
export type WinsNetworkRow = { network: string | null; posts: number | null; first_at: string | null; last_at: string | null };
export type WinsDayRow = { date: string | null; creations: number | null; credits_net: number | null; posts?: number | null; editing?: WinsEditing };
export type WinsPeriod = {
    creations: { total: number; by_type: { image: number; video: number; audio: number; other: number } };
    video_seconds: number;
    credits_used: number;
    posts: number;
    views: { total: number; networks: string[] } | null;
    editing?: WinsEditing;
    by_model?: readonly WinsModelRow[];
    posts_by_network?: readonly WinsNetworkRow[];
};
export type YourWins = { ok: true; week_start: string; week: WinsPeriod; all: WinsPeriod; daily?: readonly WinsDayRow[]; streak?: { current: number; best: number; last7: boolean[] }; milestones: WinsMilestone[] };
export const winsPolicy: CachePolicy = { name: 'your-wins', perUser: true, freshMs: 5 * 60_000, maxAgeMs: 86400000 };
export const winsDetailPolicy: CachePolicy = { name: 'your-wins-detail', perUser: true, freshMs: 5 * 60_000, maxAgeMs: 86400000 };
export const winsSeenPolicy: CachePolicy = { name: 'your-wins-seen', perUser: true, freshMs: 0, maxAgeMs: 3650 * 86400000 };
export const nextMilestone = (data: YourWins) => data.milestones.find(m => !m.reached_at) ?? null;
const pending = new Map<string, Promise<{ data: YourWins | null; fetched: boolean }>>();
const memory = new Map<string, { at: number; data: YourWins | null }>();
const stale = new Set<string>();
const staleListeners = new Set<() => void>();
subscribeCacheUser(() => { memory.clear(); pending.clear(); stale.clear(); });
// Something the card shows just changed (a check-in): the next read must go to the server, and a mounted card re-reads now.
export function invalidateYourWins(owner: string): void {
    for (const suffix of ['', ':detail']) {
        const key = `${owner}${suffix}`;
        memory.delete(key); pending.delete(key); stale.add(key);
    }
    staleListeners.forEach(listener => listener());
}
export function subscribeYourWinsStale(listener: () => void): () => void {
    staleListeners.add(listener);
    return () => { staleListeners.delete(listener); };
}
export async function fetchYourWins(api: ApiClient, onFetched?: (data: YourWins | null) => void, detail = false): Promise<YourWins | null> {
    const owner = getCacheUser();
    if (!YOUR_WINS_ENABLED || !owner) return null;
    const key = detail ? `${owner}:detail` : owner;
    const policy = detail ? winsDetailPolicy : winsPolicy;
    const path = detail ? '/api/v1/wins?view=detail' : '/api/v1/wins';
    const saved = stale.has(key) ? undefined : memory.get(key);
    if (saved && Date.now() - saved.at < policy.freshMs) return saved.data;
    let request = pending.get(key);
    if (!request) {
        request = (async () => {
            const refetch = stale.has(key);
            const cached = refetch ? null : await appCache.read<YourWins | null>(policy, owner);
            if (owner !== getCacheUser()) return { data: null, fetched: false };
            if (cached && !cached.meta.stale) {
                memory.set(key, { at: cached.meta.savedAt, data: cached.value });
                return { data: cached.value, fetched: false };
            }
            let data: YourWins | null = null;
            try { const response = await api.request<YourWins>(path); data = response?.ok === true ? response : null; } catch {}
            if (owner !== getCacheUser()) return { data: null, fetched: false };
            if (data || !refetch) stale.delete(key);
            memory.set(key, { at: Date.now(), data });
            await appCache.write(policy, data, owner).catch(() => undefined);
            return { data: owner === getCacheUser() ? data : null, fetched: true };
        })().finally(() => pending.delete(key));
        pending.set(key, request);
    }
    const result = await request;
    if (owner !== getCacheUser()) return null;
    if (result.fetched) onFetched?.(result.data);
    return result.data;
}
export function winsSeenDiff(milestones: WinsMilestone[], seen: string[] | null) {
    const reached = milestones.filter(m => m.reached_at);
    return { seen: [...new Set([...(seen ?? []), ...reached.map(m => m.key)])],
        newest: seen === null ? null : reached.filter(m => m.key !== 'first_image' && m.key !== 'first_video' && !seen.includes(m.key))
            .sort((a, b) => Date.parse(b.reached_at!) - Date.parse(a.reached_at!))[0] ?? null };
}
