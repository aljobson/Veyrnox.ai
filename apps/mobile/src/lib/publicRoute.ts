import { isListenRoute } from './secretRoutes';

const PUBLIC_SEGMENTS: readonly string[] = ['music', 'editorial', 'review', '+not-found'];

/** Pages that open without a session: shared music and listen links, editorial pages and post reviews. */
export const isPublicRoute = (segments: readonly string[], pathname: string): boolean =>
    PUBLIC_SEGMENTS.includes(segments[0] ?? '') || isListenRoute(pathname);
