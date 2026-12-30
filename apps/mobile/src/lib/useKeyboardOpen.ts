import { useEffect, useState } from 'react';
import { Keyboard, useWindowDimensions } from 'react-native';

// True while the on-screen keyboard is up. Chat screens use it to drop secondary chrome so the
// message list keeps most of the space above the keyboard.
export function useKeyboardOpen(): boolean {
    const [open, setOpen] = useState(Keyboard.isVisible());
    useEffect(() => {
        const show = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
        const hide = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
        return () => { show.remove(); hide.remove(); };
    }, []);
    return open;
}

/** Shorter than this, a window is a phone held sideways: every phone is under it and every tablet is over it. */
const SIDEWAYS_PHONE_HEIGHT = 500;

export function useSidewaysPhone(): boolean {
    return useWindowDimensions().height < SIDEWAYS_PHONE_HEIGHT;
}

// True while a person types on a phone held sideways. A button pinned above the keyboard leaves about one line there, so
// the line being typed is out of sight. Forms give the button's space to the text until the keyboard closes.
export function useTypingSideways(): boolean {
    const typing = useKeyboardOpen();
    return useSidewaysPhone() && typing;
}
