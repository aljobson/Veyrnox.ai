import { useEffect, useLayoutEffect, useRef } from 'react';

const REPEAT_MS = 90;
/** Holding starts frame by frame, then speeds up, so ten seconds takes a few seconds instead of 300 taps. */
export const holdStep = (tick: number) => tick < 10 ? 1 : tick < 25 ? 5 : 30;

/** Press handlers for a stepper button: one tap is one step, holding repeats it until release. */
export function useHoldRepeat(step: (amount: number) => void) {
    const latest = useRef(step), timer = useRef<ReturnType<typeof setInterval> | null>(null);
    useLayoutEffect(() => { latest.current = step; }, [step]);
    const stop = () => { if (timer.current !== null) clearInterval(timer.current); timer.current = null; };
    useEffect(() => stop, []);
    const start = () => {
        stop();
        let tick = 0;
        timer.current = setInterval(() => latest.current(holdStep(tick++)), REPEAT_MS);
    };
    return { onPress: () => latest.current(1), onLongPress: start, onPressOut: stop, delayLongPress: 350 };
}
