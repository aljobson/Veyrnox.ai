import { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { Button, Card, SegmentedControl, Text, themedStyles, useThemedStyles } from '../../../components/ui';
import { API_BASE } from '../../../lib/api';
import { DISCOVER_SEEDS } from '../../../lib/music/discoverSeeds';
import { t } from '../../../lib/i18n';
import { ds } from '../../../theme';
import { SafeContentScrollView } from '../../../components/SafeContentScrollView';
export default function Discover() {
    const [mood, setMood] = useState('all'), router = useRouter(), s = useThemedStyles(sheets);
    return <SafeContentScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter}>
        <Stack.Screen options={{ title: t('musicDiscover.title') }} />
        <Text>{t('musicDiscover.body')}</Text>
        <Button variant="secondary" label={t('musicLicensed.entry')} onPress={() => router.push('/music/licensed' as never)} />
        <SegmentedControl value={mood} onChange={setMood} options={['all', ...new Set(DISCOVER_SEEDS.map(seed => seed.mood))]
            .map(value => ({ value, label: t(`musicDiscover.mood.${value}`) }))} />
        <View style={s.grid}>
            {DISCOVER_SEEDS.filter(seed => mood === 'all' || seed.mood === mood).map(seed => <Card key={seed.id} style={s.tile}
                accessibilityLabel={t('musicDiscover.use', { title: seed.title })}
                onPress={() => router.push({ pathname: '/music/create', params: { sample: seed.id } } as never)}>
                <Image source={{ uri: `${API_BASE}${seed.artwork}` }} style={s.art} accessibilityIgnoresInvertColors contentFit="cover" />
                <Text variant="bodyStrong" numberOfLines={2}>{seed.title}</Text>
                <Text variant="footnote" tone="secondary">{t('musicDiscover.details', { mood: t(`musicDiscover.mood.${seed.mood}`), bpm: seed.bpm, key: seed.musicalKey })}</Text>
            </Card>)}
        </View>
    </SafeContentScrollView>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, content: { gap: ds.space.lg }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.md }, tile: { width: '47.5%', flexGrow: 1, gap: ds.space.xs, padding: ds.space.sm }, art: { width: '100%', aspectRatio: 1, borderRadius: ds.radius.md } }));
