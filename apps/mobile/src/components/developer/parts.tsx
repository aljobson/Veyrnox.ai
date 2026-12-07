import { rawText } from '../../lib/i18n/translate';
import { Pressable, Share, Text, View } from 'react-native';
import { formatLocale, t } from '../../lib/i18n';
import { colors } from '../../theme';
import { Icon } from '../ui/Icon';
import { Action, Card, styles } from '../account/shared';

const choiceMark = { width: 20 } as const;

// A key or signing secret, shown once. It lives only in the screen's memory: "I have saved it" removes it, and so does
// leaving the screen. Share opens the system sheet so it can go to a password manager; nothing is logged or stored.
export function SecretCard({ title, secret, onDone }: { title: string; secret: string; onDone: () => void }) {
    return (
        <Card title={title} help={t('dev.secret.once')}>
            <Text selectable style={styles.name} accessibilityLabel={t('dev.secret.spoken')}>{secret}</Text>
            <Action label={t('dev.secret.share')} onPress={() => void Share.share({ message: secret }).catch(() => undefined)} />
            <Action label={t('dev.secret.saved')} onPress={onDone} />
        </Card>
    );
}

export function Choice({ label, hint, on, onPress, disabled }: { label: string; hint?: string; on: boolean; onPress: () => void; disabled?: boolean }) {
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={rawText(hint ? `${label}, ${hint}` : label)}
            accessibilityState={{ checked: on, disabled: Boolean(disabled) }}
            disabled={disabled}
            onPress={onPress}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
        >
            <View style={choiceMark}>{on ? <Icon name="check" size={20} tint={colors.accent} /> : null}</View>
            <View style={{ flexShrink: 1 }}>
                <Text style={{ color: colors.text, fontSize: 15 }}>{label}</Text>
                {hint ? <Text style={{ color: colors.muted, fontSize: 12 }}>{rawText(hint)}</Text> : null}
            </View>
        </Pressable>
    );
}

export function Row({ children }: { children: React.ReactNode }) {
    return <View style={{ gap: 4 }}>{children}</View>;
}

export const shortDate = (iso: string | null): string => {
    if (!iso || Number.isNaN(Date.parse(iso))) return '';
    return new Date(iso).toLocaleString(formatLocale('en-GB'), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
