import { useCallback, useEffect, useRef } from 'react';

// How long the check may take to load, and then to finish on its own once it has loaded.
export const CAPTCHA_LOAD_LIMIT_MS = 15_000;
export const CAPTCHA_FINISH_LIMIT_MS = 30_000;

// One time limit for a security check that has gone quiet. Starting it again replaces the old one.
export function useCaptchaLimit() {
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const stop = useCallback(() => clearTimeout(timer.current), []);
    const start = useCallback((ms: number, onLimit: () => void) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(onLimit, ms);
    }, []);
    useEffect(() => stop, [stop]);
    return { start, stop };
}
