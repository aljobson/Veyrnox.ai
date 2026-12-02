import { useCallback, useEffect, useState } from 'react';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { ScrollView, View } from 'react-native';
import { Button, Chip, Text, TextField, themedStyles, useThemedStyles } from '../../../components/ui';
import { SafeContentScrollView } from '../../../components/SafeContentScrollView';
import { SamplePlayer } from '../../../components/templates/AudioSamplePlayer';
import { LICENSED_ALL, LICENSED_CATEGORIES, LICENSED_PAGE, formatDuration, licensedArtworkUrl, licensedAudioUrl, licensedStart, tracksIn } from '../../../lib/music/licensedLibrary';
import { rawText } from '../../../lib/i18n/translate';
import { t } from '../../../lib/i18n';
import { claimAudioFocus, releaseAudioFocus } from '../../../lib/audioFocus';
import { ds } from '../../../theme';

const FOCUS_ID = 'licensed-library-preview';

export default function LicensedLibrary() {
    const s = useThemedStyles(sheets), router = useRouter();
    const [category, setCategory] = useState(LICENSED_ALL), [query, setQuery] = useState(''), [limit, setLimit] = useState(LICENSED_PAGE);
    const [playing, setPlaying] = useState<string | null>(null);
    // A preview stops when the screen loses focus (Create, the queue and the library never play behind each other) and releases the shared audio focus.
    useFocusEffect(useCallback(() => () => { setPlaying(null); }, []));
    useEffect(() => { if (playing === null) releaseAudioFocus(FOCUS_ID); }, [playing]);
    useEffect(() => () => releaseAudioFocus(FOCUS_ID), []);
    const play = (id: string | null) => { if (id !== null) claimAudioFocus(FOCUS_ID, () => setPlaying(null)); setPlaying(id); };
    const list = tracksIn(category, query), shown = list.slice(0, limit);
    const pick = (value: string) => { setCategory(value); setLimit(LICENSED_PAGE); setPlaying(null); };
    return <SafeContentScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter}>
        <Stack.Screen options={{ title: t('musicLicensed.title') }} />
        <Text variant="body" tone="secondary">{t('musicLicensed.body')}</Text>
        <TextField label={t('musicLicensed.search')} value={query} onChangeText={(value) => { setQuery(value); setLimit(LICENSED_PAGE); setPlaying(null); }} autoCorrect={false} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {LICENSED_CATEGORIES.map((value) => <Chip key={value} label={value === LICENSED_ALL ? t('musicDiscover.mood.all') : value}
                selected={category === value} onPress={() => pick(value)} accessibilityRole="button" accessibilityState={{ selected: category === value }} />)}
        </ScrollView>
        <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">{t('musicLicensed.count', { shown: shown.length, total: list.length })}</Text>
        {list.length === 0 ? <Text variant="body" tone="secondary">{t('musicLicensed.empty')}</Text> : null}
        {shown.map((track) => {
            const on = playing === track.id, start = licensedStart(track);
            return <View key={track.id} style={s.card} testID={`licensed-${track.id}`}>
                <View style={s.top}>
                    <Image source={{ uri: licensedArtworkUrl(track) }} style={s.art} accessibilityIgnoresInvertColors contentFit="cover" />
                    <View style={s.meta}>
                        <Text variant="footnote" tone="secondary" numberOfLines={1}>{track.category}</Text>
                        <Text variant="bodyStrong" numberOfLines={2}>{track.title}</Text>
                        <Text variant="footnote" tone="secondary" numberOfLines={1}>{t('musicLicensed.meta', { creator: track.creator, duration: formatDuration(track.durationSec) })}</Text>
                    </View>
                </View>
                <View style={s.actions}>
                    <Button variant="secondary" icon={on ? 'pauseCircle' : 'play'} label={on ? t('musicLicensed.stop', { title: track.title }) : t('musicLicensed.play', { title: track.title })}
                        onPress={() => play(on ? null : track.id)} />
                    {start ? <Button label={t('musicLicensed.use', { title: track.title })}
                        onPress={() => router.push({ pathname: '/music/create', params: start } as never)} /> : null}
                </View>
                <Text variant="footnote" tone="secondary" selectable>{t('musicLicensed.credit')} {track.attribution}</Text>
                <Text variant="footnote" tone="secondary" selectable>{t('musicLicensed.license', { license: track.license })} · {track.licenseUrl}</Text>
                {on ? <SamplePlayer key={track.id} url={licensedAudioUrl(track)} onEnd={() => setPlaying(null)} /> : null}
            </View>;
        })}
        {limit < list.length ? <Button variant="secondary" label={rawText(t('musicLicensed.more', { count: Math.min(LICENSED_PAGE, list.length - limit) }))} onPress={() => setLimit(limit + LICENSED_PAGE)} /> : null}
    </SafeContentScrollView>;
}
const sheets = themedStyles((p) => ({
    screen: { flex: 1, backgroundColor: p.bg },
    content: { gap: ds.space.md, paddingBottom: ds.space.xl },
    chips: { gap: ds.space.sm, paddingVertical: ds.space.xs },
    card: { gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.surface },
    top: { flexDirection: 'row', gap: ds.space.md },
    art: { width: 72, height: 72, borderRadius: ds.radius.md, backgroundColor: p.surface },
    meta: { flex: 1, gap: 2 },
    actions: { gap: ds.space.sm },
}));
