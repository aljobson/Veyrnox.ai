import { isListenRoute } from './secretRoutes';

// The root layout is a Slot, so opening a listen link replaces the app screen instead of stacking on it.
// The last screen shown before a listen page is kept in memory only, so Close can return to it.
let last: string | null = null;

export function rememberAppRoute(path: string): void {
    if (path.startsWith('/') && !isListenRoute(path)) last = path;
}

export function listenReturnRoute(): string {
    return last ?? '/';
}

export function forgetAppRoute(): void {
    last = null;
}
