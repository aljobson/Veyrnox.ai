import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { plural, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { fetchCatalogCached, type CatalogModel } from '../../lib/media';
import { MOTION_COLLECTIONS, MOTION_TEMPLATES, motionHref, motionOffer, searchMotion, type MotionTemplate } from '../../lib/motionTemplates';
import { templateCountLabel } from '../../lib/templateCountLabel';
import { useScreenActive } from '../../lib/useScreenActive';
import { ds, LIST_END_PADDING } from '../../theme';
import { Chip, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { MotionTemplateCard } from './MotionTemplateCard';

const ALL = '';
const LIST_WINDOW = { initialNumToRender: 6, maxToRenderPerBatch: 6, windowSize: 5 } as const;

// Templates > Motion: every motion template, by collection or by words. Tiles on screen play; a tap pauses one.
export function MotionTemplateList() {
    const styles = useThemedStyles(sheets);
    const router = useRouter(), active = useScreenActive();
    const [catalog, setCatalog] = useState<readonly CatalogModel[] | null>(null);
    const [group, setGroup] = useState(ALL), [query, setQuery] = useState('');
    const [visible, setVisible] = useState<ReadonlySet<string>>(new Set()), [paused, setPaused] = useState<ReadonlySet<string>>(new Set());
    useEffect(() => {
        let live = true;
        fetchCatalogCached((list) => { if (live) setCatalog(list); }).catch(() => { /* Cards stay without a price; the template page says why. */ });
        return () => { live = false; };
    }, []);
    const offers = useMemo(() => new Map(MOTION_TEMPLATES.map((item) => [item.id, catalog ? motionOffer(item, catalog) : null])), [catalog]);
    const shown = useMemo(() => searchMotion(group, query), [group, query]);
    const viewable = useRef({
        onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item: MotionTemplate }[] }) => setVisible(new Set(viewableItems.map(({ item }) => item.id))),
        viewabilityConfig: { itemVisiblePercentThreshold: 50 },
    }).current;
    const playing = (id: string) => active && visible.has(id) && !paused.has(id);
    const toggle = (id: string) => setPaused((current) => new Set(current.has(id) ? [...current].filter((other) => other !== id) : [...current, id]));
    return <FlatList {...LIST_WINDOW} {...viewable} extraData={{ active, visible, paused, offers }} data={shown} numColumns={2} keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list} columnWrapperStyle={styles.columns} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<View style={styles.header}>
            <Text>{templateCountLabel({ t, plural }, shown.length)}</Text>
            <TextField accessibilityLabel={t('libraryCreate.searchTemplates')} placeholder={t('libraryCreate.searchTemplates')} value={query} onChangeText={setQuery} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {[{ id: ALL, name: t('explore.type.all') }, ...MOTION_COLLECTIONS].map(({ id, name }) => <Chip key={id} selected={group === id} accessibilityState={{ selected: group === id }} label={rawText(name)} onPress={() => setGroup(id)} />)}
            </ScrollView>
        </View>}
        ListEmptyComponent={<Text tone="secondary">{t('presets.nomatchingeffects')}</Text>}
        renderItem={({ item }) => <MotionTemplateCard item={item} offer={offers.get(item.id) ?? null} style={styles.card} playing={playing(item.id)} onPlay={() => toggle(item.id)} onOpen={() => router.push(motionHref(item))} />} />;
}

const sheets = themedStyles(() => ({
    list: { paddingBottom: LIST_END_PADDING, gap: ds.space.lg },
    header: { gap: ds.space.md },
    chips: { gap: ds.space.sm },
    columns: { gap: ds.space.md },
    // Half the row, so a lone last card keeps its size.
    card: { flex: 1, maxWidth: '50%' },
}));
