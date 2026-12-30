// Figures for the Your wins page. Pure: no React and no reads. null always means "not known" and never becomes 0.
const number = value => Number.isSafeInteger(value);
const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const utcDate = date => new Date(`${date}T00:00:00Z`);
export const isoDay = date => date.toISOString().slice(0, 10);
export const nextDay = date => isoDay(new Date(utcDate(date).getTime() + DAY_MS));

export const METRICS = Object.freeze({ creations: 'wins.creations', credits_net: 'wins.creditsSpent', posts: 'wins.posts' });

/** The days that can be drawn, oldest first. */
export const winsDays = daily => (Array.isArray(daily) ? daily.filter(day => DATE.test(day?.date ?? '')) : []);

/** A figure is offered only when at least one day carries it, so a missing one is never a row of zeros. */
export const dayMetrics = days => Object.keys(METRICS).filter(key => days.some(day => number(day[key])));

/** Bar height from 0 to 1. A refund day (below zero) and an unknown day both have no bar; their text tells them apart. */
export function barShare(days, key, value) {
    const top = Math.max(0, ...days.map(day => (number(day[key]) ? day[key] : 0)));
    return number(value) && value > 0 && top > 0 ? value / top : 0;
}

/** The day to open on: the latest one with something on it, else the last day. */
export const openingDay = days => [...days].reverse().find(day => Object.keys(METRICS).some(key => number(day[key]) && day[key] !== 0))?.date ?? days[days.length - 1]?.date ?? null;

/** Models worth a row: named, with whole figures. Order is the server's, which is most creations first and "other" last. */
export const winsModels = models => (Array.isArray(models) ? models.filter(m => m?.name && number(m.creations) && number(m.credits_net)) : []);
const named = models => winsModels(models).filter(m => m.model_id !== 'other');
const top = (rows, key) => rows.reduce((best, row) => (row[key] > 0 && row[key] > (best?.[key] ?? 0) ? row : best), null);

export const favouriteModel = models => top(named(models), 'creations');
/** Only the ten most used models come by name. If the rest together spent more, no named model is sure to be the biggest. */
export function biggestSpend(models) {
    const best = top(named(models), 'credits_net');
    const rest = winsModels(models).find(m => m.model_id === 'other');
    return best && !(rest?.credits_net > best.credits_net) ? best : null;
}

/** How strongly a bubble is coloured: 1 (used least) to 3 (used most). */
export function usageLevel(creations, models) {
    const most = Math.max(0, ...models.map(m => m.creations));
    return most > 0 && creations > 0 ? Math.max(1, Math.ceil((creations / most) * 3)) : 1;
}

const SMALLEST = 0.26, GAP = 0.04;
/**
 * Bubbles whose area follows the credits spent, packed around the biggest one. The same figures always give the same
 * picture. x, y and size are fractions of the width; `ratio` is width over height. A model with no net spend keeps the
 * smallest bubble.
 */
export function constellation(models) {
    const rows = winsModels(models);
    const most = Math.max(0, ...rows.map(m => m.credits_net));
    const placed = [];
    for (const row of rows.map((model, index) => ({ model, rank: index + 1, r: Math.max(SMALLEST, most > 0 ? Math.sqrt(Math.max(0, model.credits_net) / most) : SMALLEST) })).sort((a, b) => b.r - a.r || a.rank - b.rank)) {
        for (let step = 0; ; step += 1) {
            const angle = step * 0.35, reach = step * 0.02;
            const x = Math.cos(angle) * reach * 1.35, y = Math.sin(angle) * reach;
            if (placed.some(p => Math.hypot(p.x - x, p.y - y) < p.r + row.r + GAP)) continue;
            placed.push({ ...row, x, y });
            break;
        }
    }
    if (!placed.length) return { ratio: 1, bubbles: [] };
    const left = Math.min(...placed.map(p => p.x - p.r)), right = Math.max(...placed.map(p => p.x + p.r));
    const high = Math.min(...placed.map(p => p.y - p.r)), low = Math.max(...placed.map(p => p.y + p.r));
    // One or two models must not fill the whole card.
    const width = Math.max(right - left, 3.2 * placed[0].r), shift = (width - (right - left)) / 2, height = low - high;
    return { ratio: width / height, bubbles: placed.map(({ model, rank, r, x, y }) => ({ model, rank, size: (2 * r) / width, x: (x - left + shift) / width, y: (y - high) / height })) };
}

/** The best whole Monday week inside the daily window. Weeks with an unknown day, and weeks cut off at the start, are left out. */
export function biggestWeek(daily) {
    const weeks = new Map();
    for (const day of winsDays(daily)) {
        const date = utcDate(day.date), monday = isoDay(new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS));
        weeks.set(monday, [...(weeks.get(monday) ?? []), day]);
    }
    return [...weeks].filter(([monday, days]) => days[0].date === monday && days.every(day => number(day.creations)))
        .map(([monday, days]) => ({ monday, creations: days.reduce((sum, day) => sum + day.creations, 0) }))
        .reduce((best, week) => (week.creations > (best?.creations ?? 0) ? week : best), null);
}
export const busiestDay = daily => top(winsDays(daily), 'creations');

/** Networks with at least one post, most posts first. null means the figures are not available at all. */
export const networkRows = rows => (Array.isArray(rows) ? rows.filter(n => n?.network && number(n.posts) && n.posts > 0)
    .sort((a, b) => b.posts - a.posts || a.network.localeCompare(b.network)) : null);

/** The short highlights, each one only when the figures behind it exist. */
export function winsHighlights(data) {
    const favourite = favouriteModel(data?.all?.by_model), spend = biggestSpend(data?.all?.by_model);
    const week = biggestWeek(data?.daily), day = busiestDay(data?.daily);
    const networks = networkRows(data?.all?.posts_by_network)?.filter(n => n.first_at).sort((a, b) => a.first_at.localeCompare(b.first_at)) ?? [];
    const firstPost = data?.milestones?.find(m => m.key === 'first_post' && m.reached_at);
    return [
        ...(favourite ? [{ key: 'favourite', name: favourite.name, count: favourite.creations, unit: 'wins.creations', span: 'wins.all' }] : []),
        ...(spend ? [{ key: 'biggestSpend', name: spend.name, count: spend.credits_net, unit: 'wins.creditsSpent', span: 'wins.all' }] : []),
        ...(week ? [{ key: 'biggestWeek', week: week.monday, count: week.creations, unit: 'wins.creations', span: 'wins.last30' }] : []),
        ...(day ? [{ key: 'busiestDay', date: day.date, count: day.creations, unit: 'wins.creations', span: 'wins.last30' }] : []),
        ...(networks.length ? networks.map(n => ({ key: 'firstOn', network: n.network, date: n.first_at.slice(0, 10) }))
            : firstPost ? [{ key: 'first_post', date: firstPost.reached_at.slice(0, 10) }] : []),
    ];
}

/** Finished creations that have a real picture, clip or sound to show. Held and expired files, and songs in Trash, are left out. */
export const previewable = jobs => (Array.isArray(jobs) ? jobs.filter(job => job?.state === 'succeeded' && job.has_asset === true && !job.held && !job.music_song?.trashed) : []);
export const onDay = (jobs, date) => jobs.filter(job => typeof job.created_at === 'string' && new Date(job.created_at).toISOString().slice(0, 10) === date);
// The list reads newest first from just before this moment; the zero id keeps the next day's first creation out.
export const dayJobsPath = date => `/jobs?limit=50&before=${nextDay(date)}T00:00:00.000Z&before_id=00000000-0000-0000-0000-000000000000`;
