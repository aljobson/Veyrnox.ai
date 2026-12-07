import { musicRuntimeFlag } from './musicRuntime.js';

// Every app page renders under app/veyrnox/loading.js, so redirect() in one of
// these pages arrives as a 200 whose shell is replaced in the browser: a window
// with no document title, and the wrong page for a reader without JavaScript.
// Middleware answers the real redirect first; the pages keep theirs as a fallback.
// Conditions mirror musicBeatEditorEnabled, musicVoicesSchemaReady, musicUiEnabled and
// musicAlbumsEnabled (tests/musicRouteRedirects.test.mjs), without loading lib/musicBackend.js here.
const MUSIC_ROUTE = /^\/app\/music\/(studio|voices|workspaces|albums)\/?$/;
const STUDIO_SONG = /^\/app\/music\/studio\/([^/]+)\/?$/;
const ALBUM_FLAGS = ['ui', 'schema', 'library', 'distribution', 'publication', 'playlists', 'albums'];
const LIBRARY = { pathname: '/app/music/library', status: 307 };

const beatEditorOn = env => musicRuntimeFlag('ui', env) && musicRuntimeFlag('beatEditor', env);

function studioSongRedirect(pathname, env) {
    const segment = STUDIO_SONG.exec(pathname)?.[1];
    if (!segment || !beatEditorOn(env)) return null;
    let id;
    try { id = decodeURIComponent(segment); } catch { return null; }
    // The id only ever reaches the query, re-encoded, as the page's own redirect does.
    return { pathname: '/app/music/beats/new', search: `?song=${encodeURIComponent(id)}`, status: 307 };
}

export function musicRouteRedirect(pathname, env) {
    const route = MUSIC_ROUTE.exec(pathname)?.[1];
    if (route === 'studio') return beatEditorOn(env) ? { pathname: '/app/music/beats', status: 307 } : null;
    if (route === 'voices') return env?.MUSIC_VOICES_SCHEMA_ENABLED === 'true' ? null : LIBRARY;
    if (route === 'workspaces') return { pathname: '/app/music/library', status: 308 };
    if (route === 'albums') return ALBUM_FLAGS.every(flag => musicRuntimeFlag(flag, env)) ? null : LIBRARY;
    return studioSongRedirect(pathname, env);
}
