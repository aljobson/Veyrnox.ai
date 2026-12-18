import { AccessibilityInfo, type GestureResponderEvent } from 'react-native';

type Target = Parameters<typeof AccessibilityInfo.sendAccessibilityEvent>[0];
let previous: WeakRef<Target> | undefined;
let time = 0;

// Keep no screen alive across a balance read. The invoking button can disappear after purchase.
export function rememberButton(target: GestureResponderEvent['currentTarget']) {
    if (typeof target !== 'object' || !target || typeof WeakRef === 'undefined') return;
    previous = new WeakRef(target);
    time = Date.now();
}

export function takeOfferOrigin() {
    const target = Date.now() - time < 15000 ? previous : undefined;
    previous = undefined;
    return () => {
        const button = target?.deref();
        if (button && button.isConnected) AccessibilityInfo.sendAccessibilityEvent(button, 'focus');
    };
}
