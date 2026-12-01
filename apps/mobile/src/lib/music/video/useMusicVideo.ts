import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { asVideoError, readVideo } from './client';
import { describeVideo, pollDelay } from './shared';
import { refreshBalance, type VideoAccount } from './useVideoAccount';
import type { MusicVideo, VideoError } from './types';

/**
 * One music video, read again while something can still change. The work is on the server: leaving the screen stops only
 * the reading. Nothing is read while the app is in the background or another screen is in front.
 */
export function useMusicVideo(who: VideoAccount | null, id: string | null) {
    const [video, setVideo] = useState<MusicVideo | null>(null);
    const [error, setError] = useState<VideoError | null>(null);
    const reload = useRef<() => Promise<void>>(async () => undefined);
    useFocusEffect(useCallback(() => {
        if (!id || !who) return;
        let live = true, reading = false, failures = 0, seen: string | null = null;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const schedule = (delay: number | null) => { clearTimeout(timer); if (live && delay !== null) timer = setTimeout(() => void read(), delay); };
        async function read() {
            if (!live || reading || AppState.currentState === 'background') return;
            reading = true;
            let delay: number | null = null;
            try {
                const next = await readVideo(who!.gateway, id!);
                if (!live) return;
                failures = 0; setError(null); setVideo(next);
                const refunds = `${next.refunded_credits}|${next.status}`;
                if (seen !== null && seen !== refunds) refreshBalance(who!.api, who!.account);
                seen = refunds;
                delay = pollDelay({ live: describeVideo(next).live, ageMs: Date.now() - Date.parse(next.created_at) });
            } catch (reason) {
                if (!live) return;
                const problem = asVideoError(reason);
                setError(problem); failures += 1;
                delay = [401, 403, 404].includes(problem.status ?? 0) ? null : pollDelay({ live: true, failures, retryAfter: problem.retryAfter });
            } finally { reading = false; }
            schedule(delay);
        }
        reload.current = () => { clearTimeout(timer); return read(); };
        schedule(0);
        const sub = AppState.addEventListener('change', state => { if (state === 'active') void read(); });
        return () => { live = false; clearTimeout(timer); sub.remove(); };
    }, [who, id]));
    const shown = video && video.id === id ? video : null;
    return { video: shown, error, reload: useCallback(() => reload.current(), []) };
}
