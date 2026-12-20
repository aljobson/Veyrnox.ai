// Pure figures for the Your wins year-in-review screen (mirrors app/veyrnox/_lib/winsYear.mjs).
// null always means "not known" and never becomes 0. Never sums posts_by_network to derive the headline.
import type { WinsDayRow, WinsModelRow, WinsNetworkRow, YourWins } from './yourWins';

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const utcDate = (date: string) => new Date(`${date}T00:00:00Z`);
export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export type DayMetricKey = 'creations' | 'credits_net' | 'posts';
export const DAY_METRICS: Readonly<Record<DayMetricKey, 'wins.creations' | 'wins.creditsSpent' | 'wins.posts'>> = Object.freeze({
    creations: 'wins.creations',
    credits_net: 'wins.creditsSpent',
    posts: 'wins.posts',
});

export interface ValidDayRow {
    readonly date: string;
    readonly creations: number | null;
    readonly credits_net: number | null;
    readonly posts?: number | null;
}

export interface ValidModelRow {
    readonly model_id: string | null;
    readonly name: string;
    readonly kind: string | null;
    readonly creations: number;
    readonly credits_net: number;
}

export interface ValidNetworkRow {
    readonly network: string;
    readonly posts: number;
    readonly first_at: string | null;
    readonly last_at: string | null;
}

export type WinsHighlight =
    | { readonly key: 'favourite'; readonly name: string; readonly count: number; readonly unit: 'wins.creations'; readonly span: 'wins.all' }
    | { readonly key: 'biggestSpend'; readonly name: string; readonly count: number; readonly unit: 'wins.creditsSpent'; readonly span: 'wins.all' }
    | { readonly key: 'biggestWeek'; readonly week: string; readonly count: number; readonly unit: 'wins.creations'; readonly span: 'wins.last30' }
    | { readonly key: 'busiestDay'; readonly date: string; readonly count: number; readonly unit: 'wins.creations'; readonly span: 'wins.last30' }
    | { readonly key: 'firstOn'; readonly network: string; readonly date: string }
    | { readonly key: 'first_post'; readonly date: string };

/** The days that can be drawn, oldest first. */
export function winsDays(daily: readonly WinsDayRow[] | null | undefined): ValidDayRow[] {
    if (!Array.isArray(daily)) return [];
    return daily
        .filter((day): day is WinsDayRow & { date: string } => typeof day?.date === 'string' && DATE_RE.test(day.date))
        .map(day => ({
            date: day.date,
            creations: isWhole(day.creations) ? day.creations : null,
            credits_net: isWhole(day.credits_net) ? day.credits_net : null,
            ...(Object.prototype.hasOwnProperty.call(day, 'posts') ? { posts: isWhole(day.posts) ? day.posts : null } : {}),
        }));
}

/** A figure is offered only when at least one day carries it, so a missing one is never a row of zeros. */
export function dayMetrics(days: readonly ValidDayRow[]): DayMetricKey[] {
    return (Object.keys(DAY_METRICS) as DayMetricKey[]).filter(key => days.some(day => isWhole(day[key])));
}

/** Bar height from 0 to 1. A refund day (below zero) and an unknown day both have no bar. */
export function barShare(days: readonly ValidDayRow[], key: DayMetricKey, value: number | null | undefined): number {
    const top = Math.max(0, ...days.map(day => (isWhole(day[key]) ? day[key]! : 0)));
    return isWhole(value) && value > 0 && top > 0 ? value / top : 0;
}

/** The day to open on: the latest one with something on it, else the last day. */
export function openingDay(days: readonly ValidDayRow[]): string | null {
    const keys = Object.keys(DAY_METRICS) as DayMetricKey[];
    const active = [...days].reverse().find(day => keys.some(key => isWhole(day[key]) && day[key] !== 0));
    return active?.date ?? days[days.length - 1]?.date ?? null;
}

/** Models worth a row: named, with whole figures. Order is the server's (most creations first, "other" last). */
export function winsModels(models: readonly WinsModelRow[] | null | undefined): ValidModelRow[] {
    if (!Array.isArray(models)) return [];
    return models
        .filter((m): m is WinsModelRow & { name: string; creations: number; credits_net: number } =>
            typeof m?.name === 'string' && m.name.length > 0 && isWhole(m.creations) && isWhole(m.credits_net))
        .map(m => ({ model_id: m.model_id ?? null, name: m.name, kind: m.kind ?? null, creations: m.creations, credits_net: m.credits_net }));
}

const namedModels = (models: readonly WinsModelRow[] | null | undefined) => winsModels(models).filter(m => m.model_id !== 'other');
const topBy = <T>(rows: readonly T[], read: (row: T) => number | null | undefined): T | null =>
    rows.reduce<T | null>((best, row) => {
        const value = read(row);
        const bestValue = best ? read(best) : 0;
        return isWhole(value) && value > 0 && value > (isWhole(bestValue) ? bestValue : 0) ? row : best;
    }, null);

export const favouriteModel = (models: readonly WinsModelRow[] | null | undefined): ValidModelRow | null =>
    topBy(namedModels(models), m => m.creations);

/** Only the ten most used models come by name. If "other" spent more, no named model is sure to be the biggest. */
export function biggestSpend(models: readonly WinsModelRow[] | null | undefined): ValidModelRow | null {
    const best = topBy(namedModels(models), m => m.credits_net);
    const rest = winsModels(models).find(m => m.model_id === 'other');
    return best && !(rest && rest.credits_net > best.credits_net) ? best : null;
}

/** How strongly a model row is accented: 1 (used least) to 3 (used most). */
export function usageLevel(creations: number, models: readonly ValidModelRow[]): 1 | 2 | 3 {
    const most = Math.max(0, ...models.map(m => m.creations));
    if (most <= 0 || creations <= 0) return 1;
    return Math.min(3, Math.max(1, Math.ceil((creations / most) * 3))) as 1 | 2 | 3;
}

/** The best whole Monday week inside the daily window. Weeks with an unknown day or cut off at start are left out. */
export function biggestWeek(daily: readonly WinsDayRow[] | null | undefined): { monday: string; creations: number } | null {
    const weeks = new Map<string, ValidDayRow[]>();
    for (const day of winsDays(daily)) {
        const date = utcDate(day.date);
        const monday = isoDay(new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS));
        weeks.set(monday, [...(weeks.get(monday) ?? []), day]);
    }
    let best: { monday: string; creations: number } | null = null;
    for (const [monday, days] of weeks) {
        if (days[0].date !== monday || !days.every(d => isWhole(d.creations))) continue;
        const creations = days.reduce((sum, d) => sum + (d.creations ?? 0), 0);
        if (creations > (best?.creations ?? 0)) best = { monday, creations };
    }
    return best;
}

export const busiestDay = (daily: readonly WinsDayRow[] | null | undefined): ValidDayRow | null =>
    topBy(winsDays(daily), d => d.creations);

/** Networks with at least one post, most posts first. null means the figures are not available at all. */
export function networkRows(rows: readonly WinsNetworkRow[] | null | undefined): ValidNetworkRow[] | null {
    if (!Array.isArray(rows)) return null;
    return rows
        .filter((n): n is WinsNetworkRow & { network: string; posts: number } =>
            typeof n?.network === 'string' && n.network.length > 0 && isWhole(n.posts) && n.posts > 0)
        .map(n => ({ network: n.network, posts: n.posts, first_at: n.first_at ?? null, last_at: n.last_at ?? null }))
        .sort((a, b) => b.posts - a.posts || a.network.localeCompare(b.network));
}

/** Short highlights, each included only when the figures behind it exist. */
export function winsHighlights(data: YourWins | null | undefined): WinsHighlight[] {
    if (!data) return [];
    const favourite = favouriteModel(data.all?.by_model);
    const spend = biggestSpend(data.all?.by_model);
    const week = biggestWeek(data.daily);
    const day = busiestDay(data.daily);
    const networks = (networkRows(data.all?.posts_by_network) ?? [])
        .filter((n): n is ValidNetworkRow & { first_at: string } => typeof n.first_at === 'string' && n.first_at.length >= 10)
        .sort((a, b) => a.first_at.localeCompare(b.first_at));
    const firstPost = data.milestones?.find(m => m.key === 'first_post' && typeof m.reached_at === 'string' && m.reached_at.length >= 10);
    const out: WinsHighlight[] = [];
    if (favourite) out.push({ key: 'favourite', name: favourite.name, count: favourite.creations, unit: 'wins.creations', span: 'wins.all' });
    if (spend) out.push({ key: 'biggestSpend', name: spend.name, count: spend.credits_net, unit: 'wins.creditsSpent', span: 'wins.all' });
    if (week) out.push({ key: 'biggestWeek', week: week.monday, count: week.creations, unit: 'wins.creations', span: 'wins.last30' });
    if (day && isWhole(day.creations)) out.push({ key: 'busiestDay', date: day.date, count: day.creations, unit: 'wins.creations', span: 'wins.last30' });
    if (networks.length > 0) {
        for (const n of networks) out.push({ key: 'firstOn', network: n.network, date: n.first_at.slice(0, 10) });
    } else if (firstPost?.reached_at) {
        out.push({ key: 'first_post', date: firstPost.reached_at.slice(0, 10) });
    }
    return out;
}
