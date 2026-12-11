import { useBalance } from '../lib/useBalance';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { plural, t } from '../lib/i18n';
import { colors, type Palette } from '../theme';
import { IconSurface } from './IconAction';

// The credits balance in the header of every tab. It opens Buy credits and Credit history, so purchases stay one tap away.
export function CreditsChip({ palette = colors }: { palette?: Palette }) {
    const router = useRouter();
    const balance = useBalance();

    const label = balance === null ? t('tabs.creditsUnknown') : plural('home.credits', balance);
    return (
        <IconSurface icon="coins" label={label} badge={balance === null ? '—' : balance} tone="money" palette={palette} accessibilityHint={t('tabs.creditsHint')} onPress={() => router.push('/credits')} />
    );
}

// Account sits behind the avatar, as on the web.
export function AvatarButton({ palette = colors }: { palette?: Palette }) {
    const router = useRouter();
    return <IconSurface icon="user" label={t('tabs.account')} palette={palette} onPress={() => router.push('/account')} />;
}

export function HeaderRight({ palette = colors }: { palette?: Palette }) {
    return (
        <View style={styles.row}>
            <CreditsChip palette={palette} />
            <AvatarButton palette={palette} />
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 2, marginRight: 8 },
});
