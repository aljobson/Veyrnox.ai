import { usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

// The router supplies repeat for every native removal, including the edge swipe.
export function useEditorLeaveGuard(leaveEditor: () => Promise<boolean>, goBack: () => void) {
    const [allowLeave, setAllowLeave] = useState(false);
    const continuation = useRef<(() => void) | null>(null);
    const busy = useRef(false);
    const tearingDown = useRef(false);
    const mounted = useRef(true);
    useEffect(() => () => { mounted.current = false; }, []);
    const run = useCallback(async (repeat: () => void) => {
        if (busy.current || tearingDown.current) return;
        busy.current = true;
        continuation.current = repeat;
        try {
            if (await leaveEditor()) {
                if (mounted.current && !tearingDown.current) setAllowLeave(true);
            } else continuation.current = null;
        } finally { busy.current = false; }
    }, [leaveEditor]);
    const disablePrevention = usePreventRemove(!allowLeave, ({ repeat }) => { void run(repeat); });
    const release = useRef(disablePrevention);
    useEffect(() => { release.current = disablePrevention; }); // runs before the leave effect below
    // The router keeps which screens block removal in its own state, published by usePreventRemove's layout effect. That
    // update renders after this commit's effects, so navigating from here met the old block and the first Back did
    // nothing (QA 2026-12-06: two taps). Release explicitly, then navigate once that render has happened.
    useEffect(() => {
        if (!allowLeave || !continuation.current) return;
        const repeat = continuation.current;
        continuation.current = null;
        release.current(); // read from a ref: a new identity on a later render must not cancel the pending leave
        const timer = setTimeout(repeat, 0);
        return () => clearTimeout(timer);
    }, [allowLeave]);
    const teardown = useCallback((navigate?: () => void) => {
        tearingDown.current = true;
        continuation.current = null;
        setAllowLeave(true);
        disablePrevention();
        navigate?.();
    }, [disablePrevention]);
    return { done: () => { void run(goBack); }, teardown };
}
