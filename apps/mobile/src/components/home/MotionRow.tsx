import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { t } from '../../lib/i18n';
import type { CatalogModel } from '../../lib/media';
import { HOME_MOTION_TEMPLATES, motionHref, motionOffer } from '../../lib/motionTemplates';
import { ds } from '../../theme';
import { MotionTemplateCard } from '../templates/MotionTemplateCard';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';

// The first two clips start by themselves. The row above and the grid below play their own, so this one stays small.
const AUTOPLAY_CARDS = 2;
const CARD_RATIO = 9 / 16;

// Home's motion templates: one from each collection, and the way to the rest. `moving` is true while the row is on screen.
export function MotionRow({ catalog, moving, onLayout }: {
    readonly catalog: readonly CatalogModel[] | null; readonly moving: boolean; onLayout(event: LayoutChangeEvent): void;
}) {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
    const cards = useMemo(() => HOME_MOTION_TEMPLATES.map((item) => ({ item, offer: catalog ? motionOffer(item, catalog) : null })), [catalog]);
    const flip = (id: string) => setFlipped((current) => new Set(current.has(id) ? [...current].filter((other) => other !== id) : [...current, id]));
    return <View style={styles.section} onLayout={onLayout}>
        <View style={styles.heading}>
            <Text variant="title2" style={styles.title} accessibilityRole="header">{t('motionTemplates.title')}</Text>
            <Button variant="tertiary" size="md" label={t('explore.seeAllShort')} accessibilityLabel={t('motionTemplates.seeAll')}
                onPress={() => router.push({ pathname: '/create/presets', params: { kind: 'motion' } })} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row} contentContainerStyle={styles.cards}>
            {cards.map(({ item, offer }, index) => <MotionTemplateCard key={item.id} item={item} offer={offer} ratio={CARD_RATIO} style={styles.card}
                playing={moving && (index < AUTOPLAY_CARDS) !== flipped.has(item.id)} onPlay={() => flip(item.id)} onOpen={() => router.push(motionHref(item))} />)}
        </ScrollView>
    </View>;
}

const sheets = themedStyles(() => ({
    section: { gap: ds.space.md },
    heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { flex: 1 },
    // Runs to the screen edges, so the next card shows there is more.
    row: { marginHorizontal: -ds.space.gutter },
    cards: { gap: ds.space.md, paddingHorizontal: ds.space.gutter },
    card: { width: 150 },
}));
