import { lazy, Suspense, useCallback, useState } from 'react';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { Button, Chip, Text, TextField, themedStyles, useThemedStyles } from '../../../components/ui';
import { DiscoverShelf, DiscoverTile } from '../../../components/music/DiscoverShelf';
import { API_BASE } from '../../../lib/api';
import { browseMusic, matchesMusic } from '../../../lib/music/discoverBrowse';
import { useDiscover } from '../../../lib/music/useDiscover';
import { licensedArtworkUrl, licensedAudioUrl, licensedStart, formatDuration } from '../../../lib/music/licensedLibrary';
import { trackAboutLine } from '../../../lib/music/trackAbout';
import type { MusicSongRow } from '../../../lib/music/types';
import { t } from '../../../lib/i18n';
import { ds } from '../../../theme';
import { SafeContentScrollView } from '../../../components/SafeContentScrollView';

// Browsing recipes needs no native player.
const loadPlayer = (): typeof import('../../../components/music/DiscoverPlayer') => require('../../../components/music/DiscoverPlayer');
const PrivatePreview = lazy(async () => ({ default: loadPlayer().PrivatePreview }));
const LicensedPreview = lazy(async () => ({ default: loadPlayer().LicensedPreview }));

export default function Discover() {
    const { generation, status } = useAuth();
    return <Browse key={status + generation} signedIn={status === 'signedIn'} />;
}

function Browse({ signedIn }: { signedIn: boolean }) {
    const { api } = useAuth();
    const router = useRouter(), s = useThemedStyles(sheets);
    const [allGroups, setAllGroups] = useState(false);
    const [query, setQuery] = useState('');
    const [mood, setMood] = useState('all');
    const [playing, setPlaying] = useState<string>();
    const [error, setError] = useState<string>();
    const stop = useCallback(() => { setPlaying(undefined); setError(undefined); }, []);
    const fail = useCallback(() => { setPlaying(undefined); setError(playing); }, [playing]);
    useFocusEffect(useCallback(() => stop, [stop]));
    const { songs, history, albums, access, covers, art } = useDiscover(api, signedIn);
    const { labels, templates, groups } = browseMusic(query, mood);
    const filter = (value: string, category: string) => { stop(); setAllGroups(false); setQuery(value); setMood(category); };
    const personal = (row: MusicSongRow) => mood === 'all' && row.lifecycle_status !== 'trashed' && matchesMusic(query, row.title, trackAboutLine(row.about, t) ?? undefined);
    const recent = history.data?.filter(personal) ?? [];
    const mine = songs.data?.filter(personal) ?? [];
    const publicRows = albums.data?.filter(row => mood === 'all' && matchesMusic(query, row.title, row.handle, row.display_name)) ?? [];
    const empty = !(recent.length || mine.length || publicRows.length || templates.length || groups.length);
    const play = (id: string) => { setError(undefined); setPlaying(id === playing ? undefined : id); };
    const playLabel = (id: string, title: string) => playing === id ? t('musicLicensed.stop', { title }) : t('musicLicensed.play', { title });
    const songTile = (row: MusicSongRow, shelf: string) => {
        const id = shelf + row.id;
        return <DiscoverTile key={row.id} title={row.title} uri={covers.get(row.id)}
            label={t('music.openNamed', { title: row.title })} detail={trackAboutLine(row.about, t) ?? undefined}
            onPress={() => router.push({ pathname: '/music/[id]', params: { id: row.id } } as never)}>
            {row.audio_url !== null ? <Button variant="secondary" label={playLabel(id, row.title)} onPress={() => play(id)} /> : null}
            {playing === id ? <Suspense fallback={<Text>{t('music.loading')}</Text>}>
                <PrivatePreview id={row.id} title={row.title} />
            </Suspense> : null}
        </DiscoverTile>;
    };
    const sections = [
        { title: t('musicDiscover.home.recentlyPlayed'), items: recent, retry: history.retry },
        { title: t('musicDiscover.home.yourSongs'), items: mine, retry: songs.retry },
    ];
    return <SafeContentScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: t('musicDiscover.home.landmark') }} />
        <TextField label={t('musicDiscover.home.searchLabel')} placeholder={t('musicDiscover.home.searchPlaceholder')}
            value={query} onChangeText={value => filter(value, mood)} autoCorrect={false} maxLength={120} />
        <Text variant="title3" accessibilityRole="header">{t('musicDiscover.home.shortcutsTitle')}</Text>
        <View style={s.chips}>
            <Chip label={t('musicLicensed.entry')} onPress={() => router.push('/music/licensed' as never)} />
            {songs.data ? <>
                <Chip label={t('music.tab.songs')} onPress={() => router.push('/music' as never)} />
                <Chip label={t('musicPlaylists.title')} onPress={() => router.push('/music/playlists' as never)} />
                <Chip label={t('beat.title')} onPress={() => router.push('/beats' as never)} />
            </> : null}
            {access.data?.features.albums ? <Chip label={t('musicAlbums.title')} onPress={() => router.push('/music/albums' as never)} /> : null}
        </View>
        {access.retry ? <Retry title={t('musicDiscover.home.shortcutsTitle')} retry={access.retry} /> : null}
        {access.data?.available ? <Button label={t('music.create.title')} onPress={() => router.push('/music/create' as never)} /> : null}
        <Text variant="title3" accessibilityRole="header">{t('musicDiscover.home.browseByMood')}</Text>
        <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={s.moods}>
            {[['all', t('musicDiscover.mood.all')] as const, ...labels].map(([value, label]) =>
                <Chip key={value} label={label} accessibilityRole="tab" selected={mood === value} onPress={() => filter(query, value)} />)}
        </ScrollView>
        {query || mood !== 'all' ? <Button variant="tertiary" label={t('musicDiscover.home.clearFilters')} onPress={() => filter('', 'all')} /> : null}
        {empty ? <Text accessibilityLiveRegion="polite">{songs.pending || albums.pending || history.pending ? t('music.loading') : t('musicDiscover.home.noMatches')}</Text> : null}
        {sections.map(section => section.retry ? <Retry key={section.title} title={section.title} retry={section.retry} /> :
            <DiscoverShelf key={section.title} title={section.title} items={section.items} render={row => songTile(row, section.title)} onToggle={stop} />)}
        {albums.retry ? <Retry title={t('musicDiscover.home.publicAlbums')} retry={albums.retry} /> :
            <DiscoverShelf title={t('musicDiscover.home.publicAlbums')} items={publicRows} render={album =>
                <DiscoverTile key={album.slug} title={album.title} uri={art.get(album.slug)} label={album.title}
                    detail={t('musicAlbums.by', { name: album.display_name || album.handle })}
                    onPress={() => router.push({ pathname: '/music/album/[slug]', params: { slug: album.slug } } as never)} />} />}
        <DiscoverShelf title={t('musicDiscover.home.songTemplates')} items={templates} render={seed =>
            <DiscoverTile key={seed.id} title={seed.title} uri={API_BASE + seed.artwork}
                label={t('musicDiscover.use', { title: seed.title })}
                detail={t('musicDiscover.details', { mood: t(`musicDiscover.mood.${seed.mood}`), bpm: seed.bpm, key: seed.musicalKey })}
                onPress={() => router.push({ pathname: '/music/create', params: { sample: seed.id } } as never)} />} />
        {(allGroups ? groups : groups.slice(0, 3)).map(group => <DiscoverShelf key={group.category} title={group.label} items={group.tracks} onToggle={stop} render={track => {
            const start = licensedStart(track);
            return <DiscoverTile key={track.id} title={track.title} uri={licensedArtworkUrl(track)}
                label={playLabel(track.id, track.title)} onPress={() => play(track.id)} playback={playing === track.id}
                detail={t('musicLicensed.meta', { creator: track.creator, duration: formatDuration(track.durationSec) })}>
                {playing === track.id ? <Suspense fallback={<Text>{t('music.loading')}</Text>}>
                    <LicensedPreview url={licensedAudioUrl(track)} stop={stop} fail={fail} />
                </Suspense> : null}
                {error === track.id ? <>
                    <Text accessibilityRole="alert">{t('musicDiscover.home.audioOffline')}</Text>
                    <Button label={t('music.retry')} onPress={() => play(track.id)} />
                </> : null}
                {start ? <Button label={t('musicLicensed.use', { title: track.title })}
                    onPress={() => router.push({ pathname: '/music/create', params: start } as never)} /> : null}
                {playing === track.id ? <Text selectable variant="footnote">{track.attribution} {track.licenseUrl}</Text> : null}
            </DiscoverTile>;
        }} />)}
        {!allGroups && groups.length > 3 ? <Button variant="secondary" label={t('musicDiscover.home.seeAll')} onPress={() => setAllGroups(true)} /> : null}
    </SafeContentScrollView>;
}

function Retry({ title, retry }: { title: string; retry: () => void }) {
    return <View>
        <Text accessibilityRole="alert">{title} {t('music.loadError')}</Text>
        <Button variant="secondary" accessibilityLabel={title + ', ' + t('music.retry')} label={t('music.retry')} onPress={retry} />
    </View>;
}

const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    content: { gap: ds.space.md, paddingBottom: ds.space.xl },
    moods: { gap: ds.space.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
}));
