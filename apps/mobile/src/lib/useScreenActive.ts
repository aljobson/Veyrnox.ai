import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

// True while this screen is the one in front and the app is open, so previews stop when nobody can see them.
export function useScreenActive(): boolean {
    const [focused, setFocused] = useState(true), [appActive, setAppActive] = useState(AppState.currentState !== 'background');
    useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
    useEffect(() => { const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active')); return () => sub.remove(); }, []);
    return focused && appActive;
}
