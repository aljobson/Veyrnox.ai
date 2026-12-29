import { rawText } from '../../lib/i18n/translate';
import { formatLocale, t } from '../../lib/i18n';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { attachMessage, attachReferral, fetchReferrals, friendsLine, referralLink, type ReferralInfo, type ReferralTerms } from '../../lib/referrals';
import { colors, vividHue } from '../../theme';
import { KeyboardScreen } from '../../components/KeyboardScreen';
import { KeyboardFormScrollView } from '../../components/KeyboardFormScrollView';
import { Details, Text as UiText, useAppearance } from '../../components/ui';

function Total({ label, credits }: { readonly label: string; readonly credits: number }) {
    return (
        <View accessible style={styles.total}>
            <UiText variant="footnote" tone="secondary">{label}</UiText>
            <UiText variant="bodyStrong" style={styles.totalValue}>{credits.toLocaleString(formatLocale())}</UiText>
        </View>
    );
}

function programLine(program: ReferralTerms | null): string {
    if (!program) return t('referrals.whenafriendyoureferbuystheir');
    if (program.climb) return t('referrals.climb', { months: program.months });
    return t('referrals.program', { percent: program.percent, months: program.months });
}

function Climb({ percent, climb }: { readonly percent: number; readonly climb: NonNullable<ReferralTerms['climb']> }) {
    return (
        <View style={styles.climb}>
            <UiText variant="footnote" tone="secondary">{t('referrals.paying')}</UiText>
            <View style={styles.steps}>
                {climb.steps.map((step) => (
                    <View key={step.friends} accessible accessibilityLabel={`${t('referrals.paying')} ${step.friends.toLocaleString(formatLocale())}+, ${step.percent}%`} accessibilityState={{ selected: step.percent === percent }} style={[styles.step, step.percent === percent && styles.stepNow]}>
                        <UiText variant="footnote" tone="secondary">{step.friends.toLocaleString(formatLocale())}+</UiText>
                        <UiText variant="bodyStrong" style={styles.totalValue}>{step.percent}%</UiText>
                    </View>
                ))}
            </View>
            <UiText variant="footnote" tone="secondary">{t('referrals.now', { percent, count: climb.paying.toLocaleString(formatLocale()) })}</UiText>
        </View>
    );
}

export default function Referrals() {
    const { api } = useAuth();
    const { scheme } = useAppearance();
    const codeTone = vividHue('purple', scheme);
    const shareTone = vividHue('orange', scheme);
    const [info, setInfo] = useState<ReferralInfo | null>(null);
    const [failed, setFailed] = useState(false);
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);

    useEffect(() => {
        let live = true;
        fetchReferrals(api)
            .then((r) => live && setInfo(r))
            .catch(() => live && setFailed(true));
        return () => {
            live = false;
        };
    }, [api]);

    async function share(link: string) {
        // The system share sheet also offers Copy.
        await Share.share({ message: rawText(t('referrals.makeAIimagesvideoandaudiowith', { value1: link })) }).catch(() => undefined);
    }

    async function useCode() {
        if (!typed.trim() || busy) return;
        setBusy(true);
        setNote(null);
        try {
            await attachReferral(api, typed);
            setTyped('');
            setNote(t('referrals.doneYourfriendearnsCreditswhenyou'));
        } catch (err) {
            setNote(attachMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <KeyboardScreen style={styles.screen}><KeyboardFormScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Stack.Screen options={{ title: t('referrals.referafriend') }} />
                {failed ? (
                    <Text style={styles.error}>{t('referrals.couldnotloadthisCheckyourconnection')}</Text>
                ) : info === null ? (
                    <ActivityIndicator color={colors.accent} />
                ) : !info.enabled ? (
                    <Text style={styles.body1}>{t('referrals.referralsarenotavailablerightnow')}</Text>
                ) : (
                    <>
                        <Text style={styles.body1}>{programLine(info.program)} {t('referrals.afriendwhousesyourcodegetsno')}</Text>
                        <Details>
                            <Text style={styles.body1}>{t(info.program ? 'referrals.details' : 'referrals.detailsFirst')}</Text>
                        </Details>
                        {info.program?.climb ? <Climb percent={info.program.percent} climb={info.program.climb} /> : null}
                        <View style={[styles.codeBox, { backgroundColor: codeTone.fill, borderColor: codeTone.edge }]}>
                            <Text style={[styles.label, { color: codeTone.foregroundMuted }]}>{t('referrals.yourcode')}</Text>
                            <Text selectable style={[styles.code, { color: codeTone.foreground }]} accessibilityLabel={rawText(t('referrals.yourreferralcode', { value1: info.code.split('').join(' ') }))}>
                                {info.code}
                            </Text>
                        </View>
                        <Pressable accessibilityRole="button" style={[styles.button, { backgroundColor: shareTone.fill, borderColor: shareTone.edge }]} onPress={() => share(referralLink(info.code))}>
                            <Text style={[styles.buttonText, { color: shareTone.foreground }]}>{t('referrals.shareyourlink')}</Text>
                        </Pressable>
                        <Text style={styles.muted}>{friendsLine(info.referred)}</Text>
                        {info.program || info.pending || info.earned ? (
                            <View style={styles.totals}>
                                <Total label={t('referrals.pending')} credits={info.pending} />
                                <Total label={t('referrals.earned')} credits={info.earned} />
                            </View>
                        ) : null}
                    </>
                )}

                {info?.enabled ? (
                    <View style={styles.attach}>
                        <Text style={styles.label}>{t('referrals.haveafriendscode')}</Text>
                        <TextInput
                            style={styles.input}
                            value={typed}
                            onChangeText={setTyped}
                            placeholder={t('referrals.10lettersandnumbers')}
                            accessibilityLabel={t('referrals.friendsreferralcode10lettersand')}
                            placeholderTextColor={colors.muted}
                            autoCapitalize="characters"
                            autoCorrect={false}
                            maxLength={32}
                        />
                        <Pressable accessibilityRole="button" disabled={!typed.trim() || busy} style={[styles.secondary, (!typed.trim() || busy) && styles.off]} onPress={useCode}>
                            {busy ? <ActivityIndicator color={colors.text} /> : <Text style={styles.secondaryText}>{t('referrals.usethiscode')}</Text>}
                        </Pressable>
                        {note ? <Text style={styles.muted}>{note}</Text> : null}
                    </View>
                ) : null}
        </KeyboardFormScrollView></KeyboardScreen>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    body: { padding: 16, gap: 16 },
    body1: { color: colors.body, fontSize: 15, lineHeight: 22 },
    codeBox: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, gap: 6 },
    label: { color: colors.muted, fontSize: 13, textTransform: 'uppercase' },
    code: { color: colors.text, fontSize: 28, fontWeight: '700', letterSpacing: 3 },
    button: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
    buttonText: { color: colors.accentInk, fontWeight: '700', fontSize: 16 },
    muted: { color: colors.muted },
    climb: { gap: 8 },
    steps: { flexDirection: 'row', gap: 8 },
    step: { flex: 1, gap: 2, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 12 },
    stepNow: { borderColor: colors.accent, backgroundColor: colors.surface },
    totals: { flexDirection: 'row', flexWrap: 'wrap', gap: 32 },
    total: { gap: 2 },
    totalValue: { fontVariant: ['tabular-nums'] },
    attach: { gap: 10, paddingTop: 12 },
    input: { color: colors.text, backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: 12, padding: 14, fontSize: 16 },
    secondary: { borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
    secondaryText: { color: colors.text, fontWeight: '600' },
    off: { opacity: 0.4 },
    error: { color: colors.danger },
});
