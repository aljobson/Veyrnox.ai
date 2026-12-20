import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { ApiClient } from '../api';
import { getEntitlements, getLibraryTab, listSongs } from './client';
import { discoverAlbums, getAlbumArtworkUrl } from './albumsClient';
import { probeMusic, type MusicProbe } from './probe';
import { loadSongCovers } from './songCovers';

function useRow<T>(enabled: boolean, load: () => Promise<T>) {
    const [result, set] = useState<MusicProbe<T>>();
    const [attempt, retry] = useState(0);
    useFocusEffect(useCallback(() => {
        if (!enabled) return;
        if (attempt) set(undefined);
        let live = true;
        void probeMusic(load).then(value => { if (live) set(value); });
        return () => { live = false; };
    }, [enabled, load, attempt]));
    return {
        data: result?.state === 'on' ? result.data : undefined,
        pending: enabled && !result,
        retry: result?.state === 'error' ? () => retry(n => n + 1) : undefined,
    };
}

// Parent remounts on session change. Each shelf can finish or retry independently.
export function useDiscover(api: ApiClient, enabled: boolean) {
    const songs = useRow(enabled, useCallback(() => listSongs(api, { limit: 50 }), [api]));
    const history = useRow(enabled, useCallback(async () => {
        const tab = await getLibraryTab(api, 'history');
        return tab.tab === 'history' ? tab.songs : [];
    }, [api]));
    const albums = useRow(enabled, useCallback(() => discoverAlbums(api), [api]));
    const access = useRow(enabled, useCallback(() => getEntitlements(api), [api]));
    const [covers, setCovers] = useState<ReadonlyMap<string, string>>(new Map());
    const [art, setArt] = useState(new Map<string, string>());
    useEffect(() => {
        let live = true;
        const ids = [...history.data ?? [], ...songs.data ?? []].map(row => row.id);
        if (ids.length) void loadSongCovers(api, ids).then(value => { if (live) setCovers(value); }, () => undefined);
        return () => { live = false; };
    }, [api, songs.data, history.data]);
    useEffect(() => {
        let live = true;
        for (const album of albums.data?.filter(a => a.artwork_url).slice(0, 6) ?? []) {
            void getAlbumArtworkUrl(api, album.slug).then(url => {
                if (live && url) setArt(old => new Map(old).set(album.slug, url));
            }, () => undefined);
        }
        return () => { live = false; };
    }, [api, albums.data]);
    return { songs, history, albums, access, covers, art };
}
