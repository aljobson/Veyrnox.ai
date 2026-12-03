import {
    cancelMusicVideo, getMusicVideo, getMusicVideoSong, listMusicVideos, musicVideoRouteRefusal,
    postMusicVideoQuote, postMusicVideoRedoQuote, postMusicVideoSubmit,
} from '../../../../../../lib/musicVideoApi.js';

// The seven music video addresses (ADR-0381) in one file, because every route file costs the Worker its own manifest.
const BASE = '/api/v1/music/videos';

/** What an address answers, or null: the request's method (GET also serves HEAD) and its handler. */
function address(path) {
    if (path.length === 0) return ['GET', listMusicVideos];
    const [first, second] = path;
    if (path.length === 2 && first && second === 'cancel') {
        return ['POST', (request) => cancelMusicVideo(request, { params: { id: first } })];
    }
    if (path.length !== 1 || !first) return null;
    switch (first) {
        case 'song': return ['GET', getMusicVideoSong];
        case 'quote': return ['POST', postMusicVideoQuote];
        case 'redo-quote': return ['POST', postMusicVideoRedoQuote];
        case 'submit': return ['POST', postMusicVideoSubmit];
        default: return ['GET', (request) => getMusicVideo(request, { params: { id: first } })];
    }
}

/**
 * The segments, only when the address as written and the ones Next decoded agree. Next decodes `%73ubmit` and drops a
 * lone `index`, so either alone would give an address a second spelling that path rules and telemetry do not know.
 */
async function segments(request, { params }) {
    const { pathname } = new URL(request.url);
    if (pathname !== BASE && !pathname.startsWith(`${BASE}/`)) return null;
    const written = pathname === BASE ? [] : pathname.slice(BASE.length + 1).split('/');
    const value = (await params)?.videoPath;
    const given = Array.isArray(value) ? value : [];
    return written.length === given.length && written.every((part, i) => part === given[i]) ? written : null;
}

async function handle(request, context) {
    const path = await segments(request, context);
    const found = path && address(path);
    if (!found) return musicVideoRouteRefusal(request, null);
    const [method, handler] = found;
    if ((request.method === 'HEAD' ? 'GET' : request.method) === method) return handler(request);
    return musicVideoRouteRefusal(request, method === 'GET' ? 'GET, HEAD' : 'POST');
}

// One declaration each: the route scans read these names.
export async function GET(request, context) { return handle(request, context); }
export async function POST(request, context) { return handle(request, context); }
export async function PUT(request, context) { return handle(request, context); }
export async function PATCH(request, context) { return handle(request, context); }
export async function DELETE(request, context) { return handle(request, context); }
