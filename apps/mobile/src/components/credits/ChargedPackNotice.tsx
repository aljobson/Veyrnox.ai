import { View } from 'react-native';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';

// A pack was charged, and its credits are not confirmed yet. It stays until the server confirms them; Check again asks now.
export function ChargedPackNotice({ busy, onCheck }: { busy: boolean; onCheck: () => void }) {
    const s = useThemedStyles(sheets);
    return (
        <View testID="charged-pack-notice" style={s.card}>
            <Text variant="body" tone="secondary" accessibilityLiveRegion="polite" style={s.copy}>{t('paywallOffer.creditsOnTheWay')}</Text>
            <Button variant="secondary" accessibilityRole="button" disabled={busy} loading={busy} onPress={onCheck} label={t('paywallOffer.checkAgain')} />
        </View>
    );
}

const sheets = themedStyles(p => ({
    card: { alignSelf: 'stretch', gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    copy: { color: p.textSecondary },
}));
