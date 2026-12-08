import { isListenRoute } from './secretRoutes';

// The root Slot unmounts the app screens while a listen page shows, so back() lands on the app's first tab, not
// the screen the link was opened from. The last screen shown before a listen page is kept in memory only, so Close
// can return to it, with the tabs anchored under it so the screen keeps its back button.
let last: string | null = null;

export function rememberAppRoute(path: string): void {
    if (path.startsWith('/') && !isListenRoute(path)) last = path;
}

export function listenReturnRoute(): string | null {
    return last;
}

export function forgetAppRoute(): void {
    last = null;
}
