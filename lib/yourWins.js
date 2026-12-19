import { cinemaFeatures } from './cinema/features.js';
import { checkinEnabled } from './checkin.js';
export const yourWinsEnabled = (env) => env?.YOUR_WINS_ENABLED === 'true';
const keys = ['first_image', 'first_video', 'creations_10', 'creations_50', 'first_post', 'first_cinema_upload', 'streak_7'];
const pick = (value, names) => Object.fromEntries(names.map(key => [key, value?.[key]]));
const whole = value => (Number.isSafeInteger(value) ? value : null);
const text = value => (typeof value === 'string' ? value : null);
// Editing figures stay null when the database could not know them. null is never turned into 0.
const editing = value => Object.fromEntries(['projects_edited', 'exports_rendered', 'exported_ms', 'pauses_trimmed_ms'].map(key => [key, whole(value?.[key])]));
/** The detail figures of one period. A part the database does not return yet stays absent, so the page can say so. */
function periodDetail(value) {
    return { ...(value?.editing ? { editing: editing(value.editing) } : {}),
        ...(Array.isArray(value?.by_model) ? { by_model: value.by_model.map(m => ({ model_id: text(m?.model_id), name: text(m?.name), kind: text(m?.kind), creations: whole(m?.creations), credits_net: whole(m?.credits_net) })) } : {}),
        ...(Array.isArray(value?.posts_by_network) ? { posts_by_network: value.posts_by_network.map(n => ({ network: text(n?.network), posts: whole(n?.posts), first_at: text(n?.first_at), last_at: text(n?.last_at) })) } : {}) };
}
const day = value => ({ date: text(value?.date), creations: whole(value?.creations), credits_net: whole(value?.credits_net),
    ...(value && 'posts' in value ? { posts: whole(value.posts) } : {}), editing: editing(value?.editing) });
function period(value) {
    return { ...pick(value, ['video_seconds', 'credits_used', 'posts']),
        creations: { total: value?.creations?.total, by_type: pick(value?.creations?.by_type, ['image', 'video', 'audio', 'other']) },
        views: value?.views == null ? null : { total: value.views.total, networks: value.views.networks.filter(n => typeof n === 'string') } };
}
/** `detail` adds the figures behind the Your wins page. The plain answer never carries them. */
export function winsProjection(value, env, { detail = false } = {}) {
    const cinema = cinemaFeatures(env);
    return { ok: true, week_start: value.week_start, week: { ...period(value.week), ...(detail ? periodDetail(value.week) : {}) }, all: { ...period(value.all), ...(detail ? periodDetail(value.all) : {}) },
        ...(detail && Array.isArray(value.daily) ? { daily: value.daily.map(day) } : {}),
        ...(checkinEnabled(env) && value.streak ? { streak: pick(value.streak, ['current', 'best', 'last7']) } : {}),
        milestones: value.milestones.filter(m => keys.includes(m.key)
            && (m.key !== 'streak_7' || checkinEnabled(env) && value.streak)
            && (m.key !== 'first_cinema_upload' || cinema.content && cinema.uploads))
            .map(m => pick(m, ['key', 'reached_at', 'progress', 'target'])) };
}
