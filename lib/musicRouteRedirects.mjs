import { musicRuntimeFlag } from './musicRuntime.js';

// Every app page renders under app/veyrnox/loading.js, so redirect() in one of
// these pages arrives as a 200 whose shell is replaced in the browser: a window
// with no document title, and the wrong page for a reader without JavaScript.
// Middleware answers the real redirect first; the pages keep theirs as a fallback.
// Conditions mirror musicBeatEditorEnabled and musicVoicesSchemaReady
// (tests/musicRouteRedirects.test.mjs), without loading lib/musicBackend.js here.
const MUSIC_ROUTE = /^\/app\/music\/(studio|voices|workspaces)\/?$/;

export function musicRouteRedirect(pathname, env) {
    const route = MUSIC_ROUTE.exec(pathname)?.[1];
    if (route === 'studio') {
        return musicRuntimeFlag('ui', env) && musicRuntimeFlag('beatEditor', env)
            ? { pathname: '/app/music/beats', status: 307 } : null;
    }
    if (route === 'voices') {
        return env?.MUSIC_VOICES_SCHEMA_ENABLED === 'true' ? null : { pathname: '/app/music/library', status: 307 };
    }
    if (route === 'workspaces') return { pathname: '/app/music/library', status: 308 };
    return null;
}
