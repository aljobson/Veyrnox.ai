import { usePreventRemove } from 'expo-router';
import { useState } from 'react';

const BACK_ACTIONS = new Set(['GO_BACK', 'POP']);

/**
 * For a second step drawn on the same route: while `active`, the header's Back, the edge swipe and Android's Back call
 * `onBack` instead of closing the page. Any other way out is let through. Leave the page from code with the returned function.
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
    }
    return leave;
}
