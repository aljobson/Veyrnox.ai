import { rawText } from '../../lib/i18n/translate';
import Constants from 'expo-constants';
import { router, Stack } from 'expo-router';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, ListRow, Text as UiText } from '../../components/ui';
import { ABOUT_FACTS, LEGAL_EMAIL, LEGAL_LINKS } from '../../lib/account';
import { t } from '../../lib/i18n';
import { colors, LIST_END_PADDING } from '../../theme';

// About Veyrnox.ai: what it is, who runs it, how to write to us and the policies (the web's /about).
export default function About() {
    const version = Constants.expoConfig?.version;
    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <Stack.Screen options={{ title: t('abt.title') }} />
            <Text style={styles.lead}>{t('abt.lead')}</Text>
            <Text style={styles.heading} accessibilityRole="header">{t('abt.details')}</Text>
            <Card style={styles.card}>
                {ABOUT_FACTS.map((f, index) => (
                    <View
                        key={f.labelKey}
                        style={[styles.fact, index > 0 && styles.factDivider]}
                        accessible
                        accessibilityRole="text"
                        accessibilityLabel={rawText(`${t(f.labelKey)}: ${f.value}`)}
                    >
                        <UiText variant="footnote" tone="secondary">{t(f.labelKey)}</UiText>
                        <UiText variant="bodyStrong">{f.value}</UiText>
                    </View>
                ))}
            </Card>
            <Text style={styles.heading} accessibilityRole="header">{t('abt.contact')}</Text>
            <Card style={styles.card}>
                <ListRow title={t('abt.emailUs', { email: LEGAL_EMAIL })} accessibilityRole="button" onPress={() => void Linking.openURL(`mailto:${LEGAL_EMAIL}`)} />
                {LEGAL_LINKS.map((l) => <ListRow key={l.route} title={t(l.labelKey)} accessibilityRole="link" onPress={() => router.push(l.route)} />)}
            </Card>
            {version ? <Text style={styles.note}>{t('abt.version', { version })}</Text> : null}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, paddingBottom: 16 + LIST_END_PADDING, gap: 14 },
    lead: { color: colors.text, fontSize: 16, lineHeight: 24 },
    heading: { color: colors.muted, fontSize: 14, textTransform: 'uppercase', marginTop: 8 },
    card: { paddingVertical: 4 },
    fact: { gap: 2, paddingVertical: 12 },
    factDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    note: { color: colors.muted, fontSize: 13 },
});
