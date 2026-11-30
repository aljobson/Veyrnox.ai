import {
    cancelMusicVideo, getMusicVideo, getMusicVideoSong, listMusicVideos, postMusicVideoQuote, postMusicVideoRedoQuote, postMusicVideoSubmit,
} from '../../../../../../lib/musicVideoApi.js';
import { validMusicAuthId } from '../../../../../../lib/musicBackend.js';

// The seven music video paths (ADR-0381) share one route: each route file of its own costs the Worker about 18 KiB.
// A fixed name is never an id. A request with no caller is refused first, whatever its path or method, and every
// handler checks the caller again.
const FIXED = Object.freeze({
    '': { GET: listMusicVideos },
    song: { GET: getMusicVideoSong },
    quote: { POST: postMusicVideoQuote },
    'redo-quote': { POST: postMusicVideoRedoQuote },
    submit: { POST: postMusicVideoSubmit },
});
const withId = (handler, id) => (request) => handler(request, { params: Promise.resolve({ id }) });

function resource(path = []) {
    if (!Array.isArray(path) || path.length > 2 || path.includes('')) return null;
    const [first = '', action] = path;
    if (action === undefined) return Object.hasOwn(FIXED, first) ? FIXED[first] : { GET: withId(getMusicVideo, first) };
    return action === 'cancel' ? { POST: withId(cancelMusicVideo, first) } : null;
}

async function answer(method, request, { params }) {
    if (!validMusicAuthId(request.headers.get('x-veyrnox-auth-id'))) {
        return Response.json({ error: 'not_authenticated' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }
    const found = resource((await params)?.path);
    if (!found) return Response.json({ error: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    if (Object.hasOwn(found, method)) return found[method](request);
    return new Response(null, { status: 405, headers: { Allow: found.GET ? 'GET, HEAD, OPTIONS' : 'POST, OPTIONS', 'Cache-Control': 'no-store' } });
}

export async function GET(request, context) { return answer('GET', request, context); }
export async function POST(request, context) { return answer('POST', request, context); }
