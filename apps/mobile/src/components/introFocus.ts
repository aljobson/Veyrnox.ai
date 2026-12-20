import type { ComponentRef, RefObject } from 'react';
import { AccessibilityInfo, type View } from 'react-native';

// Wait for the new native heading or selected row to mount before moving focus.
export function scheduleIntroFocus(target: RefObject<ComponentRef<typeof View> | null>) {
    const id = requestAnimationFrame(() => {
        target.current?.focus?.();
        if (target.current) AccessibilityInfo.sendAccessibilityEvent?.(target.current, 'focus');
    });
    return () => cancelAnimationFrame(id);
}
