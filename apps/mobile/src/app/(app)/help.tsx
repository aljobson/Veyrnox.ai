import { Link, Stack, useRouter } from 'expo-router';
import { Linking, ScrollView, View } from 'react-native';
import { LEGAL_LINKS, PRIVACY_EMAIL, SUPPORT_EMAIL } from '../../lib/account';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { ds, LIST_END_PADDING } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';
import { ListRow, Text, themedStyles, useThemedStyles } from '../../components/ui';

// Help: the guides, where to write, the rules, and the way to contest a content decision. The Vey question box was
// removed from the app (ADR-0265); questions go to support or the chat.
export default function Help() {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <Stack.Screen options={{ title: t('help.help') }} />
            <Link href="/guides" asChild>
                <HelpRow icon="bookmark" label={t('helpGuides.title')} />
            </Link>
            <Section title={t('help.contactus')}>
                <HelpRow icon="envelope" label={t('help.emailsupport', { value1: SUPPORT_EMAIL })} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} />
                <Text variant="footnote" tone="secondary">{t('help.foraproblemwithachargeor', { value1: PRIVACY_EMAIL })}</Text>
            </Section>
            <Section title={t('help.topicAskinchat')}>
                <Link href="/chat" asChild>
                    <HelpRow icon="chat" label={t('help.openchat')} />
                </Link>
                <Text variant="footnote" tone="secondary">{t('help.topicAskaquestionabouthowtheapp')}</Text>
            </Section>
            <Section title={t('help.contentdecisions')}>
                <Link href="/appeals" asChild>
                    <HelpRow icon="flag" label={t('help.contentdecisionsandappeals')} />
                </Link>
                <Text variant="footnote" tone="secondary">{t('help.seeanythingrecordedagainstyouraccountand')}</Text>
                <Link href="/report" asChild>
                    <HelpRow icon="flag" label={t('help.reportaproblemorcontent')} />
                </Link>
            </Section>
            <Section title={t('help.rulesandpolicies')}>
                {LEGAL_LINKS.map((link) => (
                    <HelpRow key={link.route} icon="bookmark" label={link.label} onPress={() => router.push(link.route)} />
                ))}
            </Section>
        </ScrollView>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    const styles = useThemedStyles(sheets);
    return (
        <View style={styles.section}>
            <Text variant="footnote" tone="secondary" accessibilityRole="header">{title}</Text>
            {children}
        </View>
    );
}

// Plain rows on purpose: the owner asked for Help without feature colours.
// Link passes its onPress through this child; direct actions use the same row.
function HelpRow({ icon, label, onPress }: { icon: MenuIcon; label: string; onPress?: () => void }) {
    return <ListRow icon={icon} title={label} accessibilityLabel={rawText(label)} onPress={onPress} />;
}

const sheets = themedStyles((p) => ({
    screen: { flex: 1, backgroundColor: p.bg },
    content: { padding: ds.space.gutter, paddingBottom: ds.space.gutter + LIST_END_PADDING, gap: ds.space.xl },
    section: { gap: ds.space.sm },
}));
