import { rawText } from '../../../lib/i18n/translate';
import { usePublishScope } from '../../../lib/usePublishScope';
import { Text as StatusText } from '../../../components/ui/Text';
import { LoadError } from '../../../components/publish/LoadError';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { UnlockScreen } from '../../../components/UnlockScreen';
import { touchTarget } from '../../../lib/a11y';
import { ApiError } from '../../../lib/api';
import { formatLocale, t } from '../../../lib/i18n';
import { adNetworkName, adsErrorKey, deleteCampaign, fetchCampaignPage, money, type CampaignDetail } from '../../../lib/publishAds';
import { usePublishApi } from '../../../lib/usePublishApi';
import { colors, LIST_END_PADDING } from '../../../theme';

export default function Ads() {
    const api = usePublishApi();
    const router = useRouter();
    const [campaigns, setCampaigns] = useState<CampaignDetail[] | null>(null);
    const [canEdit, setCanEdit] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [locked, setLocked] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [reload, setReload] = useState(0);

    const canEditRef = useRef(false), running = useRef(false);
    const { guard, nextRead, scopeTick } = usePublishScope(api, () => {
        canEditRef.current = false; running.current = false;
        setCampaigns(null); setCanEdit(false); setNotice(null); setError(null); setLocked(false); setRefreshing(false);
    });

    const load = useCallback(async () => {
        const valid = nextRead('list');
        try {
            const page = await fetchCampaignPage(api);
            if (!valid()) return;
            canEditRef.current = page.canEdit;
            setCampaigns(page.campaigns);
            setCanEdit(page.canEdit);
            setError(null);
            setLocked(false);
        } catch (err) {
            if (!valid()) return;
            canEditRef.current = false; setCanEdit(false);
            setCampaigns(null);
            if (err instanceof ApiError && err.status === 402) setLocked(true);
            else setError(t(adsErrorKey(err)));
        } finally {
            if (valid()) setRefreshing(false);
        }
    }, [api, nextRead, scopeTick]);

    useFocusEffect(useCallback(() => { void load(); }, [load, reload]));

    function confirmDelete(c: CampaignDetail) {
        if (!canEditRef.current) return;
        const valid = guard(); let used = false;
        Alert.alert(t('ads.deleteTitle', { name: c.name }), t('ads.deleteBody'), [
            { text: t('ads.cancel'), style: 'cancel' },
            {
                text: t('ads.delete'),
                style: 'destructive',
                onPress: async () => {
                    if (used || !valid() || !canEditRef.current || running.current) return;
                    used = true; running.current = true;
                    try { await deleteCampaign(api, c.id); if (valid()) { setNotice(t('ads.deleted', { name: c.name })); void load(); } }
                    catch (err) { if (valid()) setNotice(t(adsErrorKey(err))); }
                    finally { if (valid()) running.current = false; }
                },
            },
        ]);
    }

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('ads.title') }} />
            {locked ? (
                <UnlockScreen feature="ads" onUnlocked={() => setReload((n) => n + 1)} />
            ) : error && !campaigns ? (
                <LoadError message={error} onRetry={() => { void load(); }} />
            ) : !campaigns ? (
                <ActivityIndicator color={colors.accent} />
            ) : (
                <FlatList
                    data={campaigns}
                    keyExtractor={(c) => c.id}
                    contentContainerStyle={{ paddingBottom: LIST_END_PADDING }}
                    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); }} />}
                    ListHeaderComponent={<View><Text style={styles.muted}>{t('ads.intro')}</Text>{notice ? <StatusText variant="inherit" style={styles.notice} accessibilityLiveRegion="polite">{notice}</StatusText> : null}</View>}
                    ListEmptyComponent={<Text style={styles.muted}>{t('ads.none')}</Text>}
                    ListFooterComponent={
                        <View>
                            {canEdit ? (
                                <Pressable accessibilityRole="button" style={[styles.add, touchTarget]} onPress={() => router.push('/publish/ads-edit')}>
                                    <Text style={styles.addText}>{t('ads.new')}</Text>
                                </Pressable>
                            ) : null}
                        </View>
                    }
                    renderItem={({ item }) => (
                        <View style={styles.card} accessible={!(canEdit && item.status === 'draft')} accessibilityLabel={rawText(`${item.name}, ${t(`ads.status.${item.status}`)}, ${money(item.dailyBudgetCents, item.currency)} ${t('ads.perDay')}`)}>
                            <Text style={styles.name}>{item.name}</Text>
                            <Text style={styles.status}>{t(`ads.status.${item.status}`)} · {adNetworkName(item.network)} · {t(`ads.mode.${item.mode}`)}</Text>
                            <Text style={styles.muted}>{t(`ads.objective.${item.objective}`)} · {money(item.dailyBudgetCents, item.currency)} {t('ads.perDay')}</Text>
                            {item.startsAt || item.endsAt ? <Text style={styles.muted}>{item.startsAt ? new Date(item.startsAt).toLocaleDateString(formatLocale()) : '…'} – {item.endsAt ? new Date(item.endsAt).toLocaleDateString(formatLocale()) : '…'}</Text> : null}
                            {item.destinationHost ? <Text style={styles.muted}>{t('ads.sendsTo', { host: item.destinationHost })}</Text> : null}
                            {canEdit && item.status === 'draft' ? (
                                <View style={styles.actions}>
                                    <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('ads.editLabel', { name: item.name }))} style={[styles.act, touchTarget]} onPress={() => router.push({ pathname: '/publish/ads-edit', params: { id: item.id } })}>
                                        <Text style={styles.webText}>{t('ads.edit')}</Text>
                                    </Pressable>
                                    <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('ads.deleteLabel', { name: item.name }))} style={[styles.act, touchTarget]} onPress={() => confirmDelete(item)}>
                                        <Text style={styles.delText}>{t('ads.delete')}</Text>
                                    </Pressable>
                                </View>
                            ) : null}
                        </View>
                    )}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 8 },
    card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14, gap: 3, marginTop: 10 },
    name: { color: colors.text, fontSize: 16, fontWeight: '600' },
    status: { color: colors.accent, fontSize: 13 },
    muted: { color: colors.muted, fontSize: 13, paddingVertical: 2 },
    web: { alignItems: 'center', justifyContent: 'center', marginTop: 12 },
    webText: { color: colors.accent, textDecorationLine: 'underline' },
    error: { color: colors.danger },
    notice: { color: colors.accent, paddingVertical: 4 },
    actions: { flexDirection: 'row', gap: 16, marginTop: 4 },
    act: { justifyContent: 'center' },
    delText: { color: colors.danger, fontWeight: '600' },
    add: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, marginTop: 16 },
    addText: { color: colors.accent, fontSize: 16, fontWeight: '600' },
});
