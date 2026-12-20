import { clearIntroSession } from './introDraft';
import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { appStorage } from './appCache';
import { FIRST_RUN_SLOT, claimWelcomeRedirect, hasSeenWelcome } from './firstRun';
import { isAnalyticsEnabled, readConsent } from './analytics/consent';
// Starts closed before any async gate read; survives navigation to the native policy.
let pending = true;
let checked = false;
type FirstRunDestination = '/analytics-consent' | '/welcome' | null;
let checking: Promise<FirstRunDestination> | null = null;
let needsWelcome = false;
let user: string | null = null;
let revision = 0;
let musicArrival: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function setFirstRunUser(id: string | null) {
    if (id === user) return;
    if (user !== null) clearIntroSession('user.' + user);
    else if (id !== null) clearIntroSession('guest');
    introRoute = null;
    musicArrival = null;
    user = id;
    revision++;
    checked = false;
    checking = null;
    needsWelcome = false;
    setFirstRunPending(id !== null);
}
export function useFirstRunUser() { return useSyncExternalStore(subscribe, () => user); }
export const isFirstRunPending = () => pending;
export function setFirstRunPending(value: boolean) { pending = value; listeners.forEach(fn => fn()); }
export function useFirstRunPending() {
    return useSyncExternalStore(subscribe, isFirstRunPending);
}
export function firstRunDestination(): Promise<FirstRunDestination> {
    if (checking) return checking;
    if (checked) return Promise.resolve(null);
    checked = true;
    const started = revision;
    const read = readDestination(started).finally(() => { if (checking === read) checking = null; });
    checking = read;
    return read;
}
async function readDestination(started: number): Promise<FirstRunDestination> {
    const [secure, fallback, consent] = await Promise.all([
        SecureStore.getItemAsync(FIRST_RUN_SLOT).catch(() => null),
        appStorage.get(FIRST_RUN_SLOT).catch(() => null),
        isAnalyticsEnabled() ? readConsent() : Promise.resolve('denied'),
    ]);
    if (started !== revision) return null;
    needsWelcome = !hasSeenWelcome(secure) && !hasSeenWelcome(fallback);
    if (isAnalyticsEnabled() && consent === null) return '/analytics-consent';
    if (needsWelcome && claimWelcomeRedirect()) return '/welcome';
    setFirstRunPending(false);
    return null;
}
export function afterAnalyticsChoice(): '/welcome' | '/' {
    if (needsWelcome && claimWelcomeRedirect()) return '/welcome';
    setFirstRunPending(false);
    return '/';
}

export function rememberFirstRunMusic(owner: string) { musicArrival = owner; }
export function takeFirstRunMusic(owner: string): boolean {
    if (musicArrival !== owner) return false;
    musicArrival = null;
    return true;
}
export function discardFirstRunMusic() { musicArrival = null; }

type IntroRoute = '/editor' | '/beats' | '/publish';
let introRoute: { owner: string; route: IntroRoute } | null = null;
export function rememberIntroRoute(owner: string, route: IntroRoute) { introRoute = { owner, route }; }
export function takeIntroRoute(owner: string) {
    if (introRoute?.owner !== owner) return null;
    const route = introRoute.route;
    introRoute = null;
    return route;
}
