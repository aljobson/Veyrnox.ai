import { instant, UUID_RE } from './calendar.js';

// The closed-stage deployment can lack the v2 read function. Only recognize
// that specific schema/grant condition, never a general denial or a timeout.
export function calendarReadUnavailable(error) {
    const { code, message } = error?.body || {};
    if (typeof message !== 'string') return false;
    return (error.status === 404 && code === 'PGRST202' && /\bpublic\.list_social_calendar_v2\b/.test(message))
        || (error.status === 403 && code === '42501' && /^permission denied for function (?:public\.)?list_social_calendar_v2$/.test(message));
}

// Project the owner's own Publish history. list_social_posts independently
// checks ownership. Never impersonate a team owner or expose write tokens.
// Require a complete bounded snapshot rather than presenting a partial month.
export async function ownerCalendarHistory(read, { authId, brand, from, to, status, network }) {
    if (brand.role !== 'owner' || brand.rpcAuthId !== authId) return null;
    const posts = [], seen = new Set();
    let cursor = null;
    for (let page = 0; page < 4; page++) {
        const data = await read('list_social_posts', {
            p_auth_id: authId, p_brand_id: brand.brandId, p_limit: 50,
            p_before_created_at: cursor?.created_at ?? null, p_before_id: cursor?.id ?? null,
        });
        if (data?.ok !== true || !Array.isArray(data.posts) || data.posts.length > 50) return null;
        for (const row of data.posts) {
            if (!row || !UUID_RE.test(row.id) || seen.has(row.id) || (row.brand_id && row.brand_id !== brand.brandId)) return null;
            seen.add(row.id);
            if (row.status === 'draft') continue;
            if (!instant(row.scheduled_at) || !Array.isArray(row.targets)) return null;
            const at = Date.parse(row.scheduled_at);
            if (at < Date.parse(from) || at >= Date.parse(to) || (status && row.status !== status)
                || (network && !row.targets.some(target => target.network === network))) continue;
            posts.push({ id: row.id, scheduled_at: row.scheduled_at, status: row.status, global_text: row.global_text,
                created_at: row.created_at, can_cancel: false, can_restore: false, can_reschedule: false,
                targets: row.targets.map(({ id, network, publish_status, platform_post_url }) =>
                    ({ id, network, publish_status, platform_post_url })) });
        }
        if (data.posts.length < 50) {
            posts.sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at) || a.id.localeCompare(b.id));
            return { brand_id: brand.brandId, role: 'owner', posts, next: null, readOnly: true };
        }
        cursor = data.posts.at(-1);
        if (!instant(cursor.created_at)) return null;
    }
    return null;
}
