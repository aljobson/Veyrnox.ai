import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Chip, Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { rawText } from '../../lib/i18n/translate';
import { plural, t } from '../../lib/i18n';
import { TIERS, filterByTier, freeLeftFor, withPremium, type Tier } from '../../lib/createOptions';
import type { FreeLeft } from '../../lib/freeAllowance';
import { estimateCredits, type CatalogModel } from '../../lib/media';
import { fetchPremiumModels } from '../../lib/premiumModels';
import { MIN_TARGET, selectedState } from '../../lib/a11y';
import { ds } from '../../theme';

interface ModelPickerSheetProps {
    readonly visible: boolean;
    readonly models: readonly CatalogModel[];
    readonly currentId: string;
    readonly freeLeft: FreeLeft;
    readonly onPick: (id: string) => void;
    readonly onClose: () => void;
}

// "Change model" on the Create form: a native page sheet (swipe down to close) listing the models of the same kind,
// each with its catalog price for the shortest run ("from N credits") and today's free runs where there are some.
// The form's Generate button still shows the exact cost for the chosen length and settings.
export function ModelPickerSheet({ visible, models: choices, currentId, freeLeft, onPick, onClose }: ModelPickerSheetProps) {
    const styles = useThemedStyles(sheets);
    // Price range chips, like the web picker: thirds of the catalog prices, shown only when there are three prices to split.
    const [tier, setTier] = useState<Tier | null>(null);
    useEffect(() => { if (visible) setTier(null); }, [visible]);
    // Premium models are listed like on the website, but cannot be picked until they open.
    const [premium, setPremium] = useState<readonly CatalogModel[]>([]);
    useEffect(() => {
        if (!visible) return;
        let active = true;
        void fetchPremiumModels().then((found) => { if (active) setPremium(found); });
        return () => { active = false; };
    }, [visible]);
    const models = withPremium(choices, premium, currentId);
    const showTiers = new Set(models.map((m) => m.credits)).size >= 3;
    const inTier = new Set(filterByTier(models, showTiers ? tier : null).map((m) => m.id));
    const shown = models.filter((m) => inTier.has(m.id) || m.id === currentId);
    return (
        <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <View style={styles.head}>
                    <Text variant="title3" tone="primary" accessibilityRole="header" style={styles.title}>{t('chat.model.title')}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={onClose} hitSlop={8} style={styles.close}>
                        <Icon name="close" size={20} />
                    </Pressable>
                </View>
                {showTiers ? (
                    <View style={styles.tiers} accessibilityLabel={t('create.tierLabel')}>
                        <Text variant="footnote" tone="secondary">{t('create.tierLabel')}</Text>
                        <View style={styles.chips}>
                            {([null, ...TIERS] as const).map((id) => (
                                <Chip key={id ?? 'all'} label={t(`create.tier.${id ?? 'all'}`)} selected={tier === id} accessibilityRole="button" accessibilityState={selectedState(tier === id)} onPress={() => setTier(id)} />
                            ))}
                        </View>
                    </View>
                ) : null}
                <ScrollView contentContainerStyle={styles.list}>
                    {shown.map((m) => {
                        const current = m.id === currentId;
                        const free = freeLeftFor(freeLeft, m.id);
                        const closed = m.gated && !current;
                        const from = plural('create.from', estimateCredits(m, m.durations[0] ?? null));
                        return (
                            <Pressable key={m.id} accessibilityRole="button" disabled={closed} accessibilityState={{ ...selectedState(current), disabled: closed }}
                                accessibilityLabel={rawText(`${free > 0 ? t('create.freeLeftLabel', { name: m.name, count: String(free) }) : m.name}, ${from}${closed ? `, ${t('projectHome.premiumClosed')}` : ''}`)}
                                onPress={() => onPick(m.id)}
                                style={({ pressed }) => [styles.row, current && styles.rowCurrent, pressed && styles.pressed]}>
                                <View style={styles.rowText}>
                                    <Text variant="bodyStrong" tone="primary">{m.name}</Text>
                                    <Text variant="footnote" tone="secondary">{from}</Text>
                                    {closed ? <Text variant="footnote" tone="secondary">{t('projectHome.premiumClosed')}</Text> : null}
                                    {free > 0 ? <Text variant="footnote" tone="accent">{plural('create.freeLeft', free)}</Text> : null}
                                </View>
                                {current ? <Icon name="check" size={20} tint={styles.accentInk.color} /> : null}
                            </Pressable>
                        );
                    })}
                </ScrollView>
            </View>
        </Modal>
    );
}

const sheets = themedStyles((p) => ({
    accentInk: { color: p.accent },
    sheet: { flex: 1, backgroundColor: p.bg },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.md, paddingHorizontal: ds.space.lg, paddingTop: ds.space.lg, paddingBottom: ds.space.sm },
    title: { flex: 1, color: p.textPrimary },
    close: { width: MIN_TARGET, height: MIN_TARGET, alignItems: 'center', justifyContent: 'center', borderRadius: MIN_TARGET / 2, backgroundColor: p.bgElevated1 },
    tiers: { gap: ds.space.xs, paddingHorizontal: ds.space.lg },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    list: { padding: ds.space.lg, paddingTop: ds.space.sm, gap: ds.space.sm },
    row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: ds.space.md, paddingHorizontal: ds.space.md, paddingVertical: ds.space.sm, borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    rowCurrent: { borderColor: p.accent },
    rowText: { flex: 1, gap: ds.space.xxs },
    pressed: { opacity: 0.7 },
}));
