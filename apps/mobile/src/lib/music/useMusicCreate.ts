import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../../auth/AuthProvider';
import { getCacheUser, subscribeCacheUser } from '../appCache';
import { getMusicCreateSession } from './createSession';
export function useMusicCreate() {
    const { api } = useAuth();
    const user = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    const flow = getMusicCreateSession(api);
    const state = useSyncExternalStore(flow.subscribe, flow.snapshot, flow.snapshot);
    const pending = useSyncExternalStore(flow.attempts.subscribe, flow.attempts.snapshot, flow.attempts.snapshot);
    const queue = useSyncExternalStore(flow.tracker.subscribe, flow.tracker.snapshot, flow.tracker.snapshot);
    useEffect(() => { if (user) void flow.load(); }, [flow, user]);
    useFocusEffect(useCallback(() => { if (user) void flow.refreshEntitlements(); }, [flow, user]));
    useEffect(() => { if (user && state.input.mode === 'custom') void flow.loadDraft(); }, [flow, user, state.input.mode]);
    // Unsaved words are saved at once when the app leaves the foreground or the screen closes (gap 5).
    useEffect(() => {
        const listener = AppState.addEventListener('change', next => {
            if (next === 'background' || next === 'inactive') void flow.flushAutosave();
        });
        return () => { listener.remove(); void flow.flushAutosave(); };
    }, [flow]);
    return { api, flow, state, pending, queue };
}
