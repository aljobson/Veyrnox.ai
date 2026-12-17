import { Linking, View } from 'react-native';
import { SUPPORT_EMAIL } from '../../lib/account';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';

// A pack charged on a path the app cannot check (only its RevenueCat id is known). No credits are promised and there is
// no Check again, since a check could never end. The pack keeps blocking a repeat purchase until support resolves it.
export function UnconfirmedPackNotice() {
    const s = useThemedStyles(sheets);
    return (
        <View testID="unconfirmed-pack-notice" style={s.card}>
            <Text variant="body" tone="secondary" accessibilityLiveRegion="polite" style={s.copy}>{t('paywallOffer.notConfirmed')}</Text>
            <Button variant="secondary" accessibilityRole="button" onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
                label={t('help.emailsupport', { value1: SUPPORT_EMAIL })} />
        </View>
    );
}

const sheets = themedStyles(p => ({
    card: { alignSelf: 'stretch', gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    copy: { color: p.textSecondary },
}));
