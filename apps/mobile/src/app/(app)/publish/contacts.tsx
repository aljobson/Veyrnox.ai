import { rawText } from '../../../lib/i18n/translate';
import { Button } from '../../../components/ui';
import { NetworkLogo } from '../../../components/publish/NetworkLogo';
import { networkName } from '../../../lib/networkLogos';
import { usePublishRole } from '../../../lib/usePublishRole';
import { LoadError } from '../../../components/publish/LoadError';
import { PlanLocked } from '../../../components/publish/PlanLocked';
import { isPlanLockMessage } from '../../../lib/publishPlanLocked';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { touchTarget } from '../../../lib/a11y';
import { t } from '../../../lib/i18n';
import { createPageReader, type Page, type Shown } from '../../../lib/pageReader';
import { STATUSES, contactsErrorKey, fetchContacts, type Contact, type Subscription } from '../../../lib/publishContacts';
import { usePublishApi } from '../../../lib/usePublishApi';
import { colors, LIST_END_PADDING } from '../../../theme';

const contactId = (c: Contact) => `${c.accountId}:${c.externalId}`;

export default function Contacts() {
    const api = usePublishApi();
    const router = useRouter();
    const role = usePublishRole(api);
    const canImport = role !== null && ['owner', 'manager', 'editor'].includes(role);
    const [contacts, setContacts] = useState<Contact[] | null>(null);
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState<Subscription | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [reader] = useState(() => createPageReader<Contact, string, Page<Contact, string>>(contactId));
    const read = useCallback(async (cursor: string | null) => {
        const page = await fetchContacts(api, { search, status, cursor });
        return { rows: page.contacts, next: page.nextCursor };
    }, [api, search, status]);

    const show = useCallback((shown: Shown<Contact, unknown> | null) => {
        if (!shown) return;
        setContacts(shown.rows);
        setHasMore(shown.hasMore);
        setError(null);
    }, []);

    const load = useCallback(async () => {
        try {
            show(await reader.reload(read));
        } catch (err) {
            setContacts(null);
            setError(t(contactsErrorKey(err)));
        }
    }, [read, reader, show]);

    async function loadMore() {
        try {
            show(await reader.more(read));
        } catch (err) {
            setError(t(contactsErrorKey(err)));
        }
    }

    useFocusEffect(useCallback(() => { void load(); }, [load]));
    const locked = !contacts && isPlanLockMessage(error);

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('contacts.title') }} />
            {locked && error ? <PlanLocked message={error} /> : <>
            {canImport ? <Button label={t('publishOps.import.title')} onPress={() => router.push('/publish/contact-import')} /> : null}
            <TextInput style={styles.input} value={search} onChangeText={setSearch} onSubmitEditing={load} returnKeyType="search" placeholder={t('contacts.search')} accessibilityLabel={t('contacts.search')} autoCapitalize="none" placeholderTextColor={colors.muted} maxLength={100} />
            <View style={styles.chips}>
                {([null, ...STATUSES] as (Subscription | null)[]).map((s) => (
                    <Pressable key={s ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: status === s }} style={[styles.chip, touchTarget, status === s && styles.chipOn]} onPress={() => setStatus(s)}>
                        <Text style={[styles.chipText, status === s && styles.chipTextOn]}>{t(s ? `contacts.status.${s}` : 'contacts.all')}</Text>
                    </Pressable>
                ))}
            </View>
            {error && !contacts ? (
                <LoadError message={error} onRetry={() => { void load(); }} />
            ) : !contacts ? (
                <ActivityIndicator color={colors.accent} />
            ) : (
                <FlatList
                    data={contacts}
                    keyExtractor={contactId}
                    onEndReached={() => { void loadMore(); }}
                    ListFooterComponent={error ? <LoadError message={error} onRetry={() => { void loadMore(); }} /> : hasMore ? <ActivityIndicator color={colors.accent} /> : undefined}
                    contentContainerStyle={{ paddingBottom: LIST_END_PADDING }}
                    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
                    ListEmptyComponent={<Text style={styles.muted}>{t('contacts.none')}</Text>}
                    renderItem={({ item }) => (
                        <Pressable accessibilityRole="button" accessibilityLabel={rawText(`${item.name}, ${networkName(item.network)}, ${t(`contacts.status.${item.status}`)}`)} style={[styles.row, touchTarget]} onPress={() => router.push({ pathname: '/publish/contact-edit', params: { accountId: item.accountId, externalId: item.externalId } })}>
                            <Text style={styles.name}>{item.name}</Text>
                            <View style={styles.chips}><NetworkLogo network={item.network} /><Text style={styles.muted}>{t('publishOps.inbox.meta', { network: networkName(item.network), account: item.accountName, kind: t(`contacts.status.${item.status}`) })}</Text></View>
                            {item.tags.length ? <Text style={styles.tags}>{item.tags.join(', ')}</Text> : null}
                        </Pressable>
                    )}
                />
            )}
            </>}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 12, gap: 8 },
    input: { backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: 12, padding: 12, color: colors.text, fontSize: 16, minHeight: 48, marginTop: 8 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
    chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { color: colors.body },
    chipTextOn: { color: colors.accentInk, fontWeight: '600' },
    row: { paddingVertical: 10, gap: 2, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
    name: { color: colors.text, fontSize: 16 },
    muted: { color: colors.muted, fontSize: 13 },
    tags: { color: colors.accent, fontSize: 13 },
    error: { color: colors.danger },
});
