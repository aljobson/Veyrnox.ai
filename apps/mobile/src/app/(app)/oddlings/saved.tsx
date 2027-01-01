import { rawText } from '../../../lib/i18n/translate';
import { Text as StatusText } from '../../../components/ui/Text';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SwipeRow } from '../../../components/SwipeRow';
import { Button } from '../../../components/ui';
import { Icon } from '../../../components/ui/Icon';
import { MIN_TARGET } from '../../../lib/a11y';
import { formatLocale, t } from '../../../lib/i18n';
import type { Passport } from '../../../lib/oddlingsLibrary';
import { useAuth } from '../../../auth/AuthProvider';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { oddlingsStore, subscribeOddlings, type OddlingsRecord } from '../../../lib/oddlingsAccountStore';
import { createOddlingsProjects, type SyncState } from '../../../lib/oddlingsProjects';
import { OddlingStage } from '../../../components/oddlings/OddlingStage';
import { ProjectChooser } from '../../../components/oddlings/ProjectChooser';
import { colors, LIST_END_PADDING } from '../../../theme';

export default function SavedPassports() {
    const router = useRouter();
    const { api } = useAuth();
    const engine = useMemo(() => createOddlingsProjects(api), [api]);
    const [owner, setOwner] = useState(getCacheUser());
    const [record, setRecord] = useState<OddlingsRecord | null>(null);
    const [state, setState] = useState<SyncState>('local');
    const [notice, setNotice] = useState<string | null>(null);
    const items = record?.local.items ?? [];
    useEffect(() => subscribeCacheUser(() => {
        setOwner(getCacheUser()); setRecord(null); setState('local'); setNotice(null);
    }), []);
    useFocusEffect(useCallback(() => {
        let live = true;
        const refresh = async () => {
            const next = await oddlingsStore.read();
            if (live && owner === getCacheUser()) setRecord(next);
        };
        const unsubscribe = subscribeOddlings(() => { void refresh(); });
        void refresh();
        void engine.syncNow().then(async result => {
            if (live && owner === getCacheUser()) {
                setState(result);
                const message = await engine.takeNotice();
                if (live && owner === getCacheUser() && message) setNotice(t(`oddlingsProjects.${message}`));
            }
        });
        return () => { live = false; unsubscribe(); };
    }, [engine, owner]));

    useEffect(() => {
        if (record?.notice) { setNotice(t(`oddlingsProjects.${record.notice}`)); void engine.takeNotice(); }
    }, [record?.notice, engine]);

    function confirmDelete(item: Passport) {
        Alert.alert(t('oddlings.saved.deleteTitle'), t('oddlings.saved.deleteBody'), [
            { text: t('oddlings.saved.cancel'), style: 'cancel' },
            { text: t('oddlings.saved.delete', { name: item.name }), style: 'destructive', onPress: () => { void oddlingsStore.remove(item.id, owner).then(() => engine.syncNow()).then(result => { if (owner === getCacheUser()) setState(result); }); } },
        ]);
    }

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('oddlings.saved.title') }} />
            <FlatList
                data={items}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.list}
                ListHeaderComponent={<View>
                    <Text accessibilityRole="header" style={styles.name}>{t('oddlings.saved.title')}</Text>
                    <StatusText variant="inherit" accessibilityLiveRegion="polite" style={styles.empty}>{t(`oddlingsProjects.${state === 'unavailable' ? state : record?.blocked ? 'full' : state}`)}</StatusText>
                    {notice ? <StatusText variant="inherit" accessibilityLiveRegion="polite" style={styles.empty}>{notice}</StatusText> : null}
                    {state !== 'unavailable' ? <ProjectChooser key={owner} api={api} engine={engine} record={record} onResult={setState} /> : null}
                </View>}
                ListEmptyComponent={record ? <View>
                    <StatusText variant="inherit" accessibilityLiveRegion="polite" style={styles.empty}>{t('oddlings.saved.empty')}</StatusText>
                    <Button variant="secondary" label={t('oddlings.build.entry')} onPress={() => router.push('/oddlings/build')} />
                </View> : undefined}
                renderItem={({ item }) => {
                    const phoneOnly = !record?.projectId || record.ops.some(o => o.kind === 'upsert' && o.id === item.id);
                    return (
                        <SwipeRow fullSwipe actions={[
                            { key: 'delete', label: t('oddlings.saved.deleteShort'), accessibilityLabel: rawText(t('oddlings.saved.delete', { name: item.name })), tone: 'danger', onPress: () => confirmDelete(item) },
                        ]}>
                        <View style={styles.card}>
                            <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('oddlings.saved.edit', { name: item.name }))}
                                accessibilityValue={phoneOnly ? { text: t('oddlingsProjects.phoneOnly') } : undefined}
                                accessibilityHint={rawText(phoneOnly ? t('oddlingsProjects.signOutHint') : undefined)} style={styles.main} onPress={() => router.push({ pathname: '/oddlings/build', params: { passport: item.id } })}>
                                <View style={styles.look}><OddlingStage picks={item.picks} focus="head" /></View>
                                <View style={styles.about}>
                                <Text style={styles.name}>{item.name}</Text>
                                <Text style={styles.sub} numberOfLines={2}>{item.picks.oddling_obsession || t('oddlings.saved.noPremise')}</Text>
                                {phoneOnly ?
                                    <Text style={styles.sub}>{t('oddlingsProjects.phoneOnly')}</Text> : null}
                                <Text style={styles.date}>{new Date(item.savedAt).toLocaleString(formatLocale())}</Text>
                                </View>
                            </Pressable>
                            <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('oddlings.saved.delete', { name: item.name }))} style={styles.del} onPress={() => confirmDelete(item)}>
                                <Icon name="close" size={20} tint={colors.danger} />
                            </Pressable>
                        </View>
                        </SwipeRow>
                    );
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    list: { padding: 16, paddingBottom: LIST_END_PADDING + 16, gap: 12 },
    empty: { color: colors.muted, textAlign: 'center', padding: 24 },
    card: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
    main: { flex: 1, flexDirection: 'row', gap: 12, padding: 12, minHeight: MIN_TARGET },
    look: { width: 76, height: 92, borderRadius: 10, overflow: 'hidden' },
    about: { flex: 1, justifyContent: 'center' },
    name: { color: colors.text, fontSize: 17, fontWeight: '800' },
    sub: { color: colors.body, fontSize: 13, marginTop: 4 },
    date: { color: colors.muted, fontSize: 11, marginTop: 8 },
    del: { width: MIN_TARGET, minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
});
