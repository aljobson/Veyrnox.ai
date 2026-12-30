import { Pressable, StyleSheet, View } from 'react-native';
import { touchTarget } from '../../lib/a11y';
import { rawText, t } from '../../lib/i18n';
import { networkName } from '../../lib/networkLogos';
import type { PublishAccount } from '../../lib/publish';
import { accountReason, listedAccounts, type PostMedia } from '../../lib/publishCompose';
import { colors } from '../../theme';
import { Text } from '../ui';
import { NetworkLogo } from './NetworkLogo';

interface AccountChoicesProps {
    accounts: readonly PublishAccount[];
    items: readonly PostMedia[];
    selectedIds: readonly string[];
    onToggle: (id: string) => void;
}

// Every connected account, usable ones first. One that cannot take the chosen files says why instead of going missing.
export function AccountChoices({ accounts, items, selectedIds, onToggle }: AccountChoicesProps) {
    const rows = listedAccounts(accounts).map(account => ({ account, reason: accountReason(account, items) }));
    return <View style={styles.chips}>
        {[...rows.filter(row => !row.reason), ...rows.filter(row => row.reason)].map(({ account, reason }) => {
            const selected = selectedIds.includes(account.id);
            // A chosen account whose files changed stays tappable, so it can be taken off the post.
            const disabled = !!reason && !selected;
            const why = reason ? t(`app.publish.accountReason.${reason}`) : null;
            return <Pressable key={account.id} accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
                accessibilityLabel={rawText([account.displayName, networkName(account.network), why].filter(Boolean).join(', '))}
                style={[styles.chip, touchTarget, selected && styles.chipOn, disabled && styles.chipOff]} onPress={() => onToggle(account.id)}>
                <View style={styles.name}>
                    <Text style={selected ? styles.textOn : disabled ? styles.textOff : styles.text}>{account.displayName}</Text>
                    <NetworkLogo network={account.network} />
                    <Text style={selected ? styles.textOn : disabled ? styles.textOff : undefined}>{networkName(account.network)}</Text>
                </View>
                {why ? <Text style={[styles.reason, selected && styles.textOn]}>{why}</Text> : null}
            </Pressable>;
        })}
    </View>;
}

const styles = StyleSheet.create({
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: 44, justifyContent: 'center', gap: 2, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
    chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipOff: { backgroundColor: colors.background, borderStyle: 'dashed' },
    name: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
    text: { color: colors.body },
    textOn: { color: colors.accentInk, fontWeight: '600' },
    textOff: { color: colors.muted },
    reason: { color: colors.muted, fontSize: 13 },
});
