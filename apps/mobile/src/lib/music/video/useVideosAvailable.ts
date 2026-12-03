import { useCallback, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../../../auth/AuthProvider';
import { ApiError, type ApiClient } from '../../api';
import { getCacheUser, subscribeCacheUser } from '../../appCache';
import { knownVideosState, readVideosState, useKnownVideosState, type VideosState } from './videosState';

// No route hands the switches to a client. This one answers before the rate limit, the database and the storage: without
// a version id it is 404 while music video is off and 400 while it is on. Anything else says nothing.
export async function probeVideos(api: Pick<ApiClient, 'request'>): Promise<'on' | 'off' | 'unknown'> {
    try { await api.request('/api/v1/music/videos/song'); return 'unknown'; }
    catch (error) {
        if (!(error instanceof ApiError)) return 'unknown';
        if (error.status === 400 && error.code === 'invalid_request') return 'on';
        return error.status === 404 && error.code === 'music_video_unavailable' ? 'off' : 'unknown';
    }
}

export function useRetryVideosState(): () => void {
    const { api } = useAuth();
    return useCallback(() => readVideosState(() => probeVideos(api)), [api]);
}
/** Whether a music video can be made now. Unknown shows no way to make one. */
export function useVideosState(): VideosState {
    const { api } = useAuth();
    const user = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    const state = useKnownVideosState();
    useFocusEffect(useCallback(() => {
        if (!user) return;
        readVideosState(() => probeVideos(api));
        // Coming back to the app is a chance to read what could not be read before.
        const sub = AppState.addEventListener('change', value => { if (value === 'active' && knownVideosState() === 'unknown') readVideosState(() => probeVideos(api)); });
        return () => sub.remove();
    }, [api, user]));
    return state;
}
