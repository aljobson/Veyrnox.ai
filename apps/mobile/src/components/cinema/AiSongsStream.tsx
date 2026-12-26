import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { API_BASE } from '../../lib/api';
import { t } from '../../lib/i18n';
import { GENRES } from '../../lib/music/publicTypes';
import { ds } from '../../theme';
import { ListRow } from '../ui/ListRow';
import { Text } from '../ui/Text';

type Track = { slug: string; title: string; display_name: string };
type Playlist = { genre: string; tracks: Track[] };

function playlistsFrom(value: unknown): Playlist[] {
    if (!value || typeof value !== 'object' || !Array.isArray((value as { playlists?: unknown }).playlists)) return [];
    return (value as { playlists: unknown[] }).playlists.flatMap(item => {
        if (!item || typeof item !== 'object') return [];
        const row = item as { genre?: unknown; tracks?: unknown };
        if (typeof row.genre !== 'string' || !Array.isArray(row.tracks)) return [];
        const tracks = row.tracks.flatMap(track => {
            if (!track || typeof track !== 'object') return [];
            const entry = track as Partial<Track>;
            return typeof entry.slug === 'string' && typeof entry.title === 'string' && typeof entry.display_name === 'string'
                ? [{ slug: entry.slug, title: entry.title, display_name: entry.display_name }] : [];
        });
        return tracks.length ? [{ genre: row.genre, tracks }] : [];
    });
}

const genreName = (genre: string) => (GENRES as readonly string[]).includes(genre) ? t(`musicPublic.genre.${genre}`) : genre;

export function AiSongsStream() {
    const router = useRouter();
    const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setPlaylists(null); setFailed(false);
        fetch(`${API_BASE}/api/music/best-of`, { signal: controller.signal })
            .then(response => {
                if (response.status === 404) return { playlists: [] };
                if (!response.ok) throw new Error('songs_unavailable');
                return response.json();
            })
            .then(value => setPlaylists(playlistsFrom(value)))
            .catch(error => { if (error?.name !== 'AbortError') setFailed(true); });
        return () => controller.abort();
    }, [attempt]);
    if (failed) return <Pressable accessibilityRole="button" style={styles.center} onPress={() => setAttempt(value => value + 1)}><Text tone="danger">{t('cinemaBrowse.songs.failed')}</Text></Pressable>;
    if (playlists === null) return <View style={styles.center}><Text tone="secondary">{t('cinemaBrowse.songs.loading')}</Text></View>;
    if (!playlists.length) return <View style={styles.center}><Text tone="secondary">{t('cinemaBrowse.songs.empty')}</Text></View>;
    return <ScrollView contentContainerStyle={styles.list}>
        {playlists.map(playlist => <View key={playlist.genre} style={styles.group}>
            <Text variant="title3">{genreName(playlist.genre)}</Text>
            {playlist.tracks.map(track => <ListRow key={track.slug} title={track.title} subtitle={track.display_name}
                onPress={() => router.push({ pathname: '/music/track/[slug]', params: { slug: track.slug } } as never)} />)}
        </View>)}
    </ScrollView>;
}

const styles = StyleSheet.create({
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: ds.space.xl },
    list: { padding: ds.space.md, gap: ds.space.xl },
    group: { gap: ds.space.xs },
});
