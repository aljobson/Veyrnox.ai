// Universal Links (iOS) and App Links (Android), ADR-0106. The server publishes the
// association files for these web paths (lib/mobileAppLinks.js, APP_LINK_PATHS); this
// maps each one to the app screen that exists for it. Keep the two lists in step.

const WEB_HOSTS = new Set(['veyrnox.ai', 'www.veyrnox.ai']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A catalog model id: letters, digits, dot, dash and underscore only.
const MODEL_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;

const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){1,3}$/;
const AUTHORIZATION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

// The sections under /app on the website that have a screen in the app.
const SECTIONS: Record<string, string> = {
    library: '/library',
    chat: '/chat',
    create: '/create',
    credits: '/credits',
    account: '/account',
    publish: '/publish',
    'video-agent': '/create/agent',
    // The App Store custom product pages open the app on these three.
    music: '/music',
    editor: '/editor',
    oddlings: '/oddlings',
};

const PUBLISH_SECTIONS: Record<string, string> = {
    accounts: '/publish/accounts',
    posts: '/publish/posts',
    analytics: '/publish/analytics',
    calendar: '/publish/calendar',
    'best-time': '/publish/best-time',
    drafts: '/publish/drafts',
    approvals: '/publish/approvals',
    brands: '/publish/brands',
    commerce: '/publish/commerce',
    ads: '/publish/ads',
    reports: '/publish/reports',
    inbox: '/publish/inbox',
    workflows: '/publish/workflows',
    smartlink: '/publish/smartlink',
    contacts: '/publish/contacts',
    queues: '/publish/queues',
    autolists: '/publish/autolists',
    team: '/publish/team',
    activity: '/publish/activity',
    developer: '/publish/developer',
};

function opened(segments: string[], query: URLSearchParams): string {
    const [section, id, extra] = segments;
    const root = section ? SECTIONS[section] : undefined;
    if (!root) return '/';
    if (id === undefined) {
        if (section === 'create') {
            const preset = query.get('preset'), model = query.get('model'), recipe = query.get('recipe');
            if (preset !== null) return /^[a-z0-9-]{1,40}$/.test(preset) ? `/templates/${preset}` : '/create';
            if (model !== null) return MODEL_ID_RE.test(model) ? `/create/${model}${recipe && MODEL_ID_RE.test(recipe) ? `?recipe=${encodeURIComponent(recipe)}` : ''}` : '/create';
        }
        return root;
    }
    // A library item opens as a creation, a chat as that thread, a model as its create form.
    if (section === 'library' && UUID_RE.test(id)) return `/job/${id}`;
    if (section === 'chat' && UUID_RE.test(id)) return `/chat/${id}`;
    if (section === 'create' && MODEL_ID_RE.test(id)) return `/create/${id}`;
    if (section === 'publish' && !extra && PUBLISH_SECTIONS[id]) return PUBLISH_SECTIONS[id];
    return root;
}

// Exact Music shapes; no query, fragment, extra segment, or encoded traversal.
function musicLink(raw: string): string {
    if (/^\/music\/tracks\/[a-f0-9]{24}$/.test(raw)) return raw.replace('/tracks/', '/track/');
    if (/^\/music\/creators\/[a-z][a-z0-9_]{2,29}$/.test(raw)) return raw.replace('/creators/', '/creator/');
    if (/^\/listen\/[A-Za-z0-9_-]{43}$/.test(raw)) return `/music${raw}`;
    return '/';
}
// Existing non-Music scheme and in-app paths retain their original handling.
export function mapAppLink(path: string): string {
    // Relative forms are validated before Router can normalize dot segments.
    if (/^\/(?:music\/(?:tracks?|creators?|listen)(?:\/|[?#]|$)|listen(?:\/|[?#]|$))/.test(path)) {
        if (/^\/music\/(?:track\/[a-f0-9]{24}|creator\/[a-z][a-z0-9_]{2,29}|listen\/[A-Za-z0-9_-]{43})$/.test(path)) return path;
        return musicLink(path);
    }
    let url: URL;
    try {
        url = new URL(path);
    } catch {
        return path;
    }
    if (url.protocol !== 'https:' || !WEB_HOSTS.has(url.hostname)) return path;
    // Inspect the raw path: URL normalizes traversal before pathname is available.
    const raw = path.replace(/^https:\/\/[^/]+/i, '');
    if (/^\/(?:music(?:\/|$)|listen(?:\/|$))/.test(raw)) {
        if (url.username || url.password || url.port) return '/';
        return musicLink(raw);
    }
    const segments = url.pathname.split('/').filter(Boolean);
    // A shared Cinema title or episode: /social-cinema/title/<id> and /social-cinema/watch/<id> (ADR-0164).
    if (segments[0] === 'social-cinema' && segments.length === 3 && UUID_RE.test(segments[2])) {
        if (segments[1] === 'title') return `/cinema/${segments[2].toLowerCase()}`;
        if (segments[1] === 'watch') return `/cinema/watch/${segments[2].toLowerCase()}`;
    }
    if (segments[0] === 'social-cinema' && segments[1] === 'series' && segments.length === 3 && /^[a-z0-9-]{1,80}$/.test(segments[2])) return `/cinema/series/${segments[2]}`;
    if (segments[0] === 'social-cinema' && segments[1] === 'pass' && segments.length === 2) return '/cinema?section=profile';
    // An assistant's connection request (the web's consent page); the id is Supabase's, so it is checked, not trusted.
    if (segments[0] === 'oauth' && segments[1] === 'consent' && segments.length === 2) {
        const id = url.searchParams.get('authorization_id');
        return id && AUTHORIZATION_ID_RE.test(id) ? `/oauth-consent?authorization_id=${encodeURIComponent(id)}` : '/';
    }
    // A team invitation and a post review request: each carries one signed token in the path, checked for shape only.
    if (segments[0] === 'social' && segments.length === 4 && segments[1] === 'team' && segments[2] === 'invite') {
        return SHARE_TOKEN_RE.test(segments[3]) ? `/team-invite?token=${encodeURIComponent(segments[3])}` : '/';
    }
    if (segments[0] === 'social' && segments.length === 3 && segments[1] === 'review') {
        return SHARE_TOKEN_RE.test(segments[2]) ? `/review?token=${encodeURIComponent(segments[2])}` : '/';
    }
    if (segments[0] !== 'app') return '/';
    return opened(segments.slice(1), url.searchParams);
}

const ROUTE_MAX_LENGTH = 1024;
const STATIC_ROUTES = new Set<string>([...Object.values(SECTIONS), ...Object.values(PUBLISH_SECTIONS), '/cinema?section=profile']);
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const TOKEN = '[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+){1,3}';
// The query a template hand-off carries (resolveAppLink): URLSearchParams output only, so no raw slash, colon, space or fragment.
const ENCODED_QUERY = '(?:\\?[A-Za-z0-9._~*%+&=-]*)?';
const ROUTE_SHAPES = [
    /^\/music\/track\/[a-f0-9]{24}$/,
    /^\/music\/creator\/[a-z][a-z0-9_]{2,29}$/,
    /^\/music\/listen\/[A-Za-z0-9_-]{43}$/,
    new RegExp(`^/(?:job|chat|cinema|cinema/watch)/${UUID}$`),
    /^\/cinema\/series\/[a-z0-9-]{1,80}$/,
    new RegExp(`^/templates/[a-z0-9-]{1,40}${ENCODED_QUERY}$`),
    new RegExp(`^/create/(?!\\.+(?:\\?|$))[A-Za-z0-9._-]{1,80}${ENCODED_QUERY}$`),
    /^\/oauth-consent\?authorization_id=[A-Za-z0-9_-]{8,128}$/,
    new RegExp(`^/(?:team-invite|review)\\?token=${TOKEN}$`),
];

/**
 * Whether a string is an in-app route this file (or resolveAppLink, for a template hand-off) can produce. Used before a
 * route is kept for later (pendingLink.ts): one leading slash, no scheme, no host, nothing outside the shapes above.
 * Keep it in step with mapAppLink.
 */
export function isAppLinkRoute(route: unknown): route is string {
    if (typeof route !== 'string' || route.length > ROUTE_MAX_LENGTH || !route.startsWith('/') || route.startsWith('//')) return false;
    return STATIC_ROUTES.has(route) || ROUTE_SHAPES.some(shape => shape.test(route));
}
