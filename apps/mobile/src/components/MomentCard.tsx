import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { t } from '../lib/i18n';
import { ds } from '../theme';
import { Icon, Text, themedStyles, useThemedStyles } from './ui';
import { VeyCharacter } from './VeyCharacter';

export const MOMENT_MS = 5000;

/** Vey cheering for a win that has no result to open: a purchase, a check-in, a published post. Closes by itself. */
export function MomentCard({ title, motion, onDismiss }: { title: string; motion: boolean; onDismiss: () => void }) {
    const s = useThemedStyles(sheets);
    useEffect(() => {
        const timer = setTimeout(onDismiss, MOMENT_MS);
        return () => clearTimeout(timer);
    }, [onDismiss]);
    return <View testID="moment-card" style={s.card}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><VeyCharacter width={64} mood={motion ? 'clap' : 'cheer'} still={!motion} /></View>
        <Text variant="bodyStrong" style={s.title}>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('wins.close')} onPress={onDismiss} style={s.close}><Icon name="close" /></Pressable>
    </View>;
}
const sheets = themedStyles(p => ({
    card: { width: '100%', maxWidth: 520, flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.xl, borderWidth: 1, borderColor: p.accent, backgroundColor: p.bgElevated1, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
    title: { flex: 1 },
    close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
