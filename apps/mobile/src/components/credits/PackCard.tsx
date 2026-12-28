import { rawText } from '../../lib/i18n/translate';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { DisplayPackage } from '../../lib/billing';
import { formatLocale, formatNumber, isRtlLocale, plural, t } from '../../lib/i18n';
import type { typicalCosts } from '../../lib/creditOffers';
import { ds } from '../../theme';
import { Card, Chip, Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { peekRoom } from '../VeyCardPeek';
export function PackCard({ pack, best, saving, costs, busy, chosen, disabled, onItsWay, unconfirmed, readOnly, selectionMode = 'button', selected, compact, onPress, children }: {
    children?: ReactNode; pack: DisplayPackage; best?: boolean; saving?: number | null; costs?: ReturnType<typeof typicalCosts> | null;
    selectionMode?: 'button' | 'radio'; selected?: boolean; compact?: boolean;
    busy?: boolean; chosen?: boolean; disabled?: boolean;
    /** A store charge still being checked: "On its way". Only the server's own credited answer releases it. */
    onItsWay?: boolean;
    /** A RevenueCat-only charge, which cannot be checked from the app: the card says it cannot be bought now. */
    unconfirmed?: boolean;
    readOnly?: boolean; onPress?: () => void;
}) {
    const s = useThemedStyles(sheets);
    const credits = plural('credits.pack', pack.credits ?? 0, { count: formatNumber(pack.credits ?? 0) });
    const videos = costs?.video ? Math.floor((pack.credits ?? 0) / costs.video).toLocaleString(formatLocale()) : null;
    const images = costs?.image ? Math.floor((pack.credits ?? 0) / costs.image).toLocaleString(formatLocale()) : null;
    const example = videos && images ? t('creditsPage.examples', { videos, images }) : videos ? t('creditsPage.videos', { videos }) : images ? t('creditsPage.images', { images }) : null;
    const save = saving != null && saving >= 1 ? t('creditsPage.save', { pct: saving }) : null;
    const isSelected = !!(chosen || selected);
    // A charged pack has no buy control, and its card cannot be pressed, until the server confirms it (store) or for good (RevenueCat).
    const held = !!onItsWay || !!unconfirmed;
    const inactive = !!disabled || held;
    // The visible buy control is a label on the card itself: the card is the one pressable, so one tap starts one purchase.
    // In Arabic the price is isolated, so it keeps its order inside the right-to-left label.
    const priceText = isRtlLocale() ? `\u2066${pack.priceString}\u2069` : pack.priceString;
    const buyLabel = !readOnly && selectionMode === 'button' && onPress && !held ? `${t('pricing.packs.buy')} · ${priceText}` : null;
    const stateLabel = onItsWay ? t('credits.packs.onItsWay') : unconfirmed ? t('paywallOffer.notConfirmed') : buyLabel ? t('pricing.packs.buy') : null;
    return <Card onPress={readOnly ? undefined : () => { if (!inactive) onPress?.(); }} disabled={inactive} accessibilityRole={readOnly ? undefined : selectionMode}
        selected={isSelected} accessibilityState={{ disabled: inactive, busy: !!busy, ...(selectionMode === 'radio' ? { checked: isSelected } : {}) }}
        accessibilityLabel={rawText([stateLabel, credits, pack.priceString, best && t('creditsPage.best'), save].filter(Boolean).join(', '))} style={[s.card, compact && s.compact, isSelected && s.selected, isSelected && s.peek]}>
        {children}
        <View style={s.row}><Text variant="caption" tone="tertiary">{t('creditsPage.pack')}</Text><View style={s.badges}>
            {best ? <Chip label={t('creditsPage.best')} /> : null}
            {isSelected ? <View testID="pack-selected-indicator" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.selectedMark}>
                <Icon name="check" size={16} tint={s.selectedInk.color} />
            </View> : null}
        </View></View>
        <View style={s.band}><Icon name="coins" tint={s.value.color} /><Text variant="title2" tone="primary" style={s.value}>{credits}</Text></View>
        <View style={s.row}>{busy ? <ActivityIndicator color={s.money.color} /> : <Text variant="title3" tone="primary">{pack.priceString}</Text>}{save ? <Text variant="footnote" tone="secondary">{save}</Text> : null}</View>
        {onItsWay ? <View testID="pack-on-its-way" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.onItsWay}>
            <Text variant="bodyStrong" style={s.onItsWayInk}>{t('credits.packs.onItsWay')}</Text>
        </View> : unconfirmed ? <View testID="pack-not-confirmed" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.onItsWay}>
            <Text variant="bodyStrong" style={s.heldInk}>{t('paywallOffer.notConfirmed')}</Text>
        </View> : buyLabel ? <View testID="pack-buy-control" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.buy, inactive && s.buyOff]}>
            <Text variant="bodyStrong" style={[s.buyInk, inactive && s.buyOffInk]}>{buyLabel}</Text>
        </View> : null}
        <View style={s.divider}>{[compact ? null : t('credits.packs.neverExpire'), example].filter(Boolean).map(line => <View key={line} style={s.check}><Icon name="check" size={16} /><Text variant="footnote" tone="secondary" style={s.copy}>{line}</Text></View>)}</View>
    </Card>;
}
export function PackTaxNote() { return <Text variant="caption" tone="tertiary">{t('creditsPage.tax')}</Text>; }
const sheets = themedStyles(p => ({
    compact: { padding: ds.space.sm, gap: ds.space.xs },
    card: { gap: ds.space.md }, selected: { backgroundColor: p.bgElevated2 }, peek: { marginTop: peekRoom() }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm, flexWrap: 'wrap' },
    badges: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: ds.space.xs, flexWrap: 'wrap' },
    selectedMark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accent }, selectedInk: { color: p.onAccent },
    band: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2 },
    buy: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: ds.space.md, borderRadius: ds.radius.md, backgroundColor: p.accent },
    buyInk: { color: p.onAccent, textAlign: 'center' },
    // The same grey a disabled Button uses.
    buyOff: { backgroundColor: p.surface }, buyOffInk: { color: p.textTertiary },
    onItsWay: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: ds.space.md, paddingVertical: ds.space.sm, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2 },
    onItsWayInk: { color: p.textSecondary, textAlign: 'center' },
    // The not-confirmed sentence may be long: it takes the panel's full width and wraps, still centred.
    heldInk: { color: p.textSecondary, textAlign: 'center', alignSelf: 'stretch' },
    value: { color: p.textPrimary }, money: { color: p.textPrimary }, copy: { flex: 1 }, check: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: p.borderSubtle, paddingTop: ds.space.md, gap: ds.space.sm },
}));
