import { rawText } from '../../../lib/i18n/translate';
import { Text as StatusText } from '../../../components/ui/Text';
import { LoadError } from '../../../components/publish/LoadError';
import { Text as ThemedText, themedStyles, useThemedStyles } from '../../../components/ui';
import { NetworkLogo } from '../../../components/publish/NetworkLogo';
import { networkName } from '../../../lib/networkLogos';
import { EmptyState } from '../../../components/EmptyState';
import { formatLocale, t, t as tr } from '../../../lib/i18n';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { createPageReader, type Page, type Shown } from '../../../lib/pageReader';
import { fetchPosts, postLabel, publishErrorMessage, targetStatusLabel, type PostsCursor, type PublishPost } from '../../../lib/publish';
import { colors } from '../../../theme';
import { HeaderAction } from '../../../components/HeaderAction';
import { celebrateMoment } from '../../../lib/veyMotion';
import { usePublishApi } from '../../../lib/usePublishApi';
import { useAssetLinks } from '../../../components/JobThumb';
import { PostThumb } from '../../../components/CreationThumbs';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(formatLocale()) : null);

export default function Posts() {
    const api = usePublishApi();
    const links = useAssetLinks(api);
    const networkStyles = useThemedStyles(networkSheets);
    const router = useRouter();
    const { done } = useLocalSearchParams<{ done?: string }>();
    const arrived = done === 'scheduled' ? 'compose.doneScheduled' : done === 'queued' ? 'compose.doneQueued' : done === 'posted' ? 'compose.donePosted' : null;
    const [doneKey, setDoneKey] = useState(arrived);
    // The param is used up here: coming back to this screen later is not a second win.
    useEffect(() => {
        if (!arrived) return;
        setDoneKey(arrived);
        celebrateMoment(tr(arrived));
        router.setParams({ done: undefined });
    }, [arrived, router]);
    const [posts, setPosts] = useState<PublishPost[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [reader] = useState(() => createPageReader<PublishPost, PostsCursor, Page<PublishPost, PostsCursor>>((post) => post.id));
    const read = useCallback(async (cursor: PostsCursor | null) => {
        const rows = await fetchPosts(api, cursor ?? undefined);
        const last = rows[rows.length - 1];
        return { rows, next: last?.createdAt ? { createdAt: last.createdAt, id: last.id } : null };
    }, [api]);

    const show = useCallback((shown: Shown<PublishPost, unknown> | null) => {
        if (!shown) return;
        setPosts(shown.rows);
        setError(null);
    }, []);

    const load = useCallback(async () => {
        try {
            show(await reader.reload(read));
        } catch (err) {
            setError(publishErrorMessage(err));
        }
    }, [read, reader, show]);

    // Every return to this screen: disconnecting an account or changing a post elsewhere changes what this list says.
    useFocusEffect(useCallback(() => { void load(); }, [load]));

    async function loadMore() {
        try {
            show(await reader.more(read));
        } catch (err) {
            setError(publishErrorMessage(err));
        }
    }

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('publish.posts'), headerRight: () => <HeaderAction label={t('publish.newpost')} onPress={() => router.push('/publish/compose')} /> }} />
            {doneKey ? <StatusText variant="inherit" style={styles.done} accessibilityRole="alert" accessibilityLiveRegion="polite">{tr(doneKey)}</StatusText> : null}
            {error && !posts ? (
                <LoadError message={error} onRetry={() => { void load(); }} />
            ) : !posts ? (
                <ActivityIndicator color={colors.accent} />
            ) : (
                <FlatList
                    data={posts}
                    keyExtractor={(p) => p.id}
                    onEndReached={() => { void loadMore(); }}
                    onEndReachedThreshold={0.4}
                    ListFooterComponent={error ? <LoadError message={error} onRetry={() => { void loadMore(); }} /> : undefined}
                    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
                    ListEmptyComponent={<EmptyState title={tr('empty.posts.title')} body={tr('empty.posts.body')} actionLabel={tr('empty.posts.action')} href="/publish/compose" />}
                    renderItem={({ item }) => (
                        <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('publish.post2', { value1: postLabel(item), value2: item.text.slice(0, 60) }))} style={styles.row} onPress={() => router.push({ pathname: '/publish/post/[id]', params: { id: item.id } })}>
                            <PostThumb links={links} media={item.media} />
                            <View style={styles.copy}>
                                <Text style={[styles.status, (item.status === 'failed' || item.targets.some((target) => target.publishStatus === 'failed')) && styles.bad]}>{postLabel(item)}{item.scheduledAt ? `  ·  ${when(item.scheduledAt)}` : ''}</Text>
                                <Text style={styles.text} numberOfLines={2}>{item.text || t('calendar.noText')}</Text>
                                {item.targets.length ? item.targets.map(target => <View key={target.id} style={networkStyles.row}><NetworkLogo network={target.network} /><ThemedText tone="secondary">{networkName(target.network)}</ThemedText>{target.publishStatus === 'failed' ? <ThemedText tone="danger">{targetStatusLabel(target.publishStatus)}</ThemedText> : null}</View>) : <Text style={styles.muted}>{t('publish.nonetworks')}</Text>}
                            </View>
                        </Pressable>
                    )}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 16 },
    row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 14, gap: 12, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
    copy: { flex: 1, gap: 4 },
    status: { color: colors.accent, fontSize: 13, fontWeight: '600' },
    bad: { color: colors.danger },
    text: { color: colors.text, fontSize: 16 },
    muted: { color: colors.muted, fontSize: 13 },
    error: { color: colors.danger, paddingTop: 16 },
    done: { color: colors.text, backgroundColor: colors.surface, borderRadius: 10, padding: 12, marginBottom: 12, fontSize: 14 },
});

const networkSheets = themedStyles(() => ({ row: { flexDirection: 'row', alignItems: 'center', gap: 6 } }));
