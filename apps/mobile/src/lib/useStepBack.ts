import { usePreventRemove } from 'expo-router';
import { useState } from 'react';

// Longer than a screen transition, so a page that did leave is gone by then.
const STAYED_MS = 1000;
const BACK_ACTIONS = new Set(['GO_BACK', 'POP']);

/**
 * For a second step drawn on the same route: while `active`, the header's Back and Android's Back call `onBack` instead of
 * closing the page, and the iOS edge swipe does nothing. Any other way out is let through. Leave the page from code with
 * the returned function.
 */
export function useStepBack(active: boolean, onBack: () => void): (navigate: () => void) => void {
    const [leaving, setLeaving] = useState(false);
    const release = usePreventRemove(active && !leaving, ({ data, repeat }) => {
        if (BACK_ACTIONS.has(data.action.type)) onBack();
        else leave(repeat);
    });
    // The router drops the block on its next render, so an immediate navigation would still be stopped (see useEditorLeaveGuard).
    function leave(navigate: () => void) {
        setLeaving(true);
        release();
        setTimeout(navigate, 0);
        // If the page is still here (the navigation failed, or left it underneath), Back must be a step again.
        setTimeout(() => setLeaving(false), STAYED_MS);
    }
    return leave;
}
