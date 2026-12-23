import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/** How much of the screen's foot the on-screen keyboard covers, in points: 0 while it is closed. */
export function useKeyboardHeight(): number {
    const [height, setHeight] = useState(() => Keyboard.metrics?.()?.height ?? 0);
    useEffect(() => {
        const ios = Platform.OS === 'ios';
        const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', event => setHeight(event.endCoordinates.height));
        const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
        return () => { show.remove(); hide.remove(); };
    }, []);
    return height;
}
