import { View } from 'react-native';
import { ds, receipt } from '../../theme';
import { plural, t } from '../../lib/i18n';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { CostTick } from './CreateResult';

const TOOTH = 12;
const TEETH = 48;

export interface PriceReceiptProps {
    item: string;
    /** The figure the press already confirms, from the catalog or the server's quote. Never computed here. */
    credits: number;
}

/** The price printed once, with the refund promise (ADR-0380 phase 5). */
export function PriceReceipt({ item, credits }: PriceReceiptProps) {
    const s = useThemedStyles(sheets);
    return (
        <View testID="create-receipt" style={s.slip}>
            <View style={s.paper}>
                <View style={s.row}>
                    <Text variant="footnote" style={s.ink}>{item}</Text>
                    <CostTick value={credits}><Text variant="title2" style={s.price} accessibilityLiveRegion="polite">{credits === 0 ? t('library.costFree') : plural('library.cost', credits)}</Text></CostTick>
                </View>
                {credits === 0 ? null : <>
                    <View style={s.rule} />
                    <Text variant="footnote" style={s.muted}>{t('create.receipt.refund')}</Text>
                </>}
            </View>
            <View style={s.teeth}>{Array.from({ length: TEETH }, (_, i) => <View key={i} style={s.tooth} />)}</View>
        </View>
    );
}

const sheets = themedStyles(() => ({
    slip: { alignSelf: 'stretch' },
    paper: { backgroundColor: receipt.paper, padding: ds.space.lg, gap: ds.space.sm, borderTopLeftRadius: ds.radius.xs, borderTopRightRadius: ds.radius.xs },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: ds.space.md, rowGap: ds.space.xs },
    ink: { color: receipt.ink, flexShrink: 1 },
    price: { color: receipt.money, fontVariant: ['tabular-nums'] },
    rule: { borderBottomWidth: 1, borderStyle: 'dashed', borderColor: receipt.inkMuted },
    muted: { color: receipt.inkMuted },
    teeth: { flexDirection: 'row', height: TOOTH / 2, overflow: 'hidden' },
    tooth: { width: 0, height: 0, borderLeftWidth: TOOTH / 2, borderRightWidth: TOOTH / 2, borderTopWidth: TOOTH / 2, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: receipt.paper },
}));
