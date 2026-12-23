import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// The last answer the system gave, kept between mounts. Null until the first read answers.
let known: boolean | null = null;

export function lastKnownReducedMotion(): boolean | null {
    return known;
}

function subscribe(onValue: (value: boolean) => void, onUnreadable: () => void): () => void {
    let live = true;
    const accept = (value: boolean) => {
        known = value;
        onValue(value);
    };
    AccessibilityInfo.isReduceMotionEnabled()
        .then((value) => { if (live) accept(value); })
        .catch(() => { if (live) onUnreadable(); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', accept);
    return () => {
        live = false;
        sub.remove();
    };
}

export function useReducedMotion() {
    const [reduced, setReduced] = useState(true);
    useEffect(() => subscribe(setReduced, () => {}), []);
    return reduced;
}

// The root layout mounts this once, so the last known answer stays current when no screen on show reads the setting.
export function ReducedMotionWatch() {
    useReducedMotion();
    return null;
}

// Like useReducedMotion, but null until the system has answered, so an entrance can wait for the real preference instead
// of running (or skipping) on the cautious default.
export function useReducedMotionResolved(): boolean | null {
    const [reduced, setReduced] = useState<boolean | null>(null);
    useEffect(() => subscribe(setReduced, () => setReduced(true)), []);
    return reduced;
}
