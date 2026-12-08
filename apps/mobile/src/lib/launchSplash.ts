import { useEffect } from 'react';
import { SplashScreen } from 'expo-router';

export const LAUNCH_SPLASH_MAX_MS = 8_000;
let held = false;
let released = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function holdLaunchSplash(): void {
    if (held || released) return;
    held = true;
    timer = setTimeout(releaseLaunchSplash, LAUNCH_SPLASH_MAX_MS);
    void SplashScreen.preventAutoHideAsync().catch(() => {});
}

export function releaseLaunchSplash(): void {
    if (released) return;
    released = true;
    clearTimeout(timer);
    timer = undefined;
    try { SplashScreen.hide(); } catch { /* A missing native splash must not block the screen. */ }
}

export function useReleaseLaunchSplash(ready: boolean): void {
    useEffect(() => { if (ready) releaseLaunchSplash(); }, [ready]);
}
