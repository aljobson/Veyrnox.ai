import { type Href, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { plural, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { fetchCatalogCached, type CatalogModel } from '../../lib/media';
import { MOTION_COLLECTIONS, motionHref, motionOffer, searchMotion, type MotionOffer, type MotionTemplate } from '../../lib/motionTemplates';
import { templateCountLabel } from '../../lib/templateCountLabel';
import { tilesOnScreen } from '../../lib/tilesOnScreen';
import { useScreenActive } from '../../lib/useScreenActive';
import { ds, LIST_END_PADDING } from '../../theme';
import { Chip, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';
import { MotionTemplateCard } from './MotionTemplateCard';

const ALL = '';
const LIST_WINDOW = { initialNumToRender: 6, maxToRenderPerBatch: 6, windowSize: 5 } as const;

// Prices are worked out as cards are drawn: the Studio list is long, and each price reads every shot against every model.
type PriceOf<T> = (item: T, catalog: readonly CatalogModel[]) => MotionOffer | null;
function offersFor<T extends MotionTemplate>(catalog: readonly CatalogModel[] | null, priceOf: PriceOf<T>) {
    const known = new Map<string, MotionOffer | null>();
    return (item: T): MotionOffer | null => {
        if (!catalog) return null;
        if (!known.has(item.id)) known.set(item.id, priceOf(item, catalog));
        return known.get(item.id) ?? null;
    };
}

// Templates > Motion: every motion template, by collection or by words.
export const MotionTemplateList = () => <ShotTemplateList groups={MOTION_COLLECTIONS} search={searchMotion} />;

// Templates made shot by shot. Tiles at least half on screen play; a tap pauses or resumes one. The tile the person started
// plays while any of it shows, and with Reduce Motion on it is the only one that plays.
export function ShotTemplateList<T extends MotionTemplate>({ groups, search, priceOf = motionOffer, hrefOf = motionHref }: {
    readonly groups: readonly { readonly id: string; readonly name: string }[];
    readonly search: (group: string, query: string) => readonly T[];
    readonly priceOf?: PriceOf<T>;
    readonly hrefOf?: (item: T) => Href;
}) {
    const styles = useThemedStyles(sheets);
    const router = useRouter(), active = useScreenActive(), reduced = useReducedMotion();
    const [catalog, setCatalog] = useState<readonly CatalogModel[] | null>(null);
    const [group, setGroup] = useState(ALL), [query, setQuery] = useState('');
    const [visible, setVisible] = useState<ReadonlySet<string>>(new Set()), [paused, setPaused] = useState<ReadonlySet<string>>(new Set());
    const [started, setStarted] = useState<string | null>(null);
    useEffect(() => { setStarted(null); }, [active, group, query]);
    useEffect(() => {
        let live = true;
        fetchCatalogCached((list) => { if (live) setCatalog(list); }).catch(() => { /* Cards stay without a price; the template page says why. */ });
        return () => { live = false; };
    }, []);
    const offerOf = useMemo(() => offersFor(catalog, priceOf), [catalog, priceOf]);
    const shown = useMemo(() => search(group, query), [search, group, query]);
    const viewable = useRef(tilesOnScreen<T>((item) => item.id, setVisible, (showing) => setStarted((id) => (id !== null && showing.has(id) ? id : null)))).current;
    const playing = (id: string) => active && (id === started || (!reduced && visible.has(id) && !paused.has(id)));
    const toggle = (id: string) => {
        const pausing = playing(id);
        setPaused((current) => new Set(pausing ? [...current, id] : [...current].filter((other) => other !== id)));
        setStarted(pausing ? null : id);
    };
    return <FlatList {...LIST_WINDOW} {...viewable} extraData={{ active, visible, paused, started, reduced, offerOf }} data={shown} numColumns={2} keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list} columnWrapperStyle={styles.columns} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<View style={styles.header}>
            <Text>{templateCountLabel({ t, plural }, shown.length)}</Text>
            <TextField accessibilityLabel={t('libraryCreate.searchTemplates')} placeholder={t('libraryCreate.searchTemplates')} value={query} onChangeText={setQuery} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {[{ id: ALL, name: t('explore.type.all') }, ...groups].map(({ id, name }) => <Chip key={id} selected={group === id} accessibilityState={{ selected: group === id }} label={rawText(name)} onPress={() => setGroup(id)} />)}
            </ScrollView>
        </View>}
        ListEmptyComponent={<Text tone="secondary">{t('presets.nomatchingeffects')}</Text>}
        renderItem={({ item }) => <MotionTemplateCard item={item} offer={offerOf(item)} style={styles.card} playing={playing(item.id)} onPlay={() => toggle(item.id)} onOpen={() => router.push(hrefOf(item))} />} />;
}

const sheets = themedStyles(() => ({
    list: { paddingBottom: LIST_END_PADDING, gap: ds.space.lg },
    header: { gap: ds.space.md },
    chips: { gap: ds.space.sm },
    columns: { gap: ds.space.md },
    // Half the row, so a lone last card keeps its size.
    card: { flex: 1, maxWidth: '50%' },
}));
