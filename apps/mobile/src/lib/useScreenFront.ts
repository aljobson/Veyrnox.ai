import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';

const useFocus = useFocusEffect ?? ((effect: () => void | (() => void)) => useEffect(effect, [effect]));

/** Whether the person is looking at this screen. A tab mounts with false: it can exist before it is opened. */
export function useScreenFront(initial: boolean): boolean {
    const [front, setFront] = useState(initial);
    useFocus(useCallback(() => { setFront(true); return () => setFront(false); }, []));
    return front;
}
