import { rawText } from '../lib/i18n/translate';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ApiClient } from '../lib/api';
import { formatLocale, t } from '../lib/i18n';
import { libraryChoices, type LibraryChoice, type LibraryKind } from '../lib/librarySource';
import { fetchCatalogCached, mediaApi, type CatalogModel, type Job, type JobPage } from '../lib/media';
import { colors as pageColors, studioColors } from '../theme';
import { JobThumb, useAssetLinks } from './JobThumb';

interface Props {
    readonly editorSheet?: boolean;
    readonly api: ApiClient;
    readonly kind: LibraryKind;
    readonly onPick: (choice: LibraryChoice) => void;
    readonly onClose: () => void;
}

// The person's own finished creations of one kind, newest first, to use as a file without downloading it again.
export function LibraryChooser({ api, kind, onPick, onClose, editorSheet }: Props) {
    // The editor is always dark, whatever the phone's appearance.
    const styles = editorSheet ? editorStyles : pageStyles, colors = editorSheet ? studioColors : pageColors;
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [next, setNext] = useState<JobPage['next']>(null);
    const [models, setModels] = useState<CatalogModel[]>([]);
    const [failed, setFailed] = useState(false);
    const loading = useRef(false);
    const links = useAssetLinks(api);

    async function load(cursor?: JobPage['next']) {
        if (loading.current) return;
        loading.current = true;
        try {
            const page = await mediaApi(api).listJobs(cursor ?? undefined);
            setJobs((j) => [...(j ?? []), ...page.jobs]);
            setNext(page.next);
        } catch {
            setFailed(true);
        } finally {
            loading.current = false;
        }
    }

    useEffect(() => {
        void load();
        fetchCatalogCached((list) => setModels(list)).catch(() => setFailed(true));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when opened
    }, []);

    const choices = useMemo(() => libraryChoices(jobs ?? [], models, kind), [jobs, models, kind]);

    // Only editors lack a scrolling Create parent.
    const List = editorSheet ? ScrollView : View;
    const content = (
            <View style={[styles.sheet, editorSheet && { flex: 1 }]} onAccessibilityEscape={onClose}>
                <View style={styles.bar}>
                    <Text style={styles.title} accessibilityRole="header">{t(kind === 'music' || kind === 'sound' ? `libsrc.title.${kind}` : 'libsrc.title')}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('oddlings.build.done')} style={styles.done} onPress={onClose}>
                        <Text style={styles.doneText}>{t('oddlings.build.done')}</Text>
                    </Pressable>
                </View>
                {failed && !jobs ? (
                    <Text style={styles.error}>{t('library.loadError')}</Text>
                ) : jobs === null ? (
                    <ActivityIndicator color={colors.accent} />
                ) : (
                    <List>
                        {!choices.length ? (failed ? <Text style={styles.error}>{t('library.loadError')}</Text> : <Text style={styles.muted}>{t(next ? 'libsrc.emptyMore' : 'libsrc.empty', { kind: t(`libsrc.kind.${kind}`) })}</Text>) : null}
                        {choices.map(item => (
                            <Pressable key={item.jobId} accessibilityRole="button" accessibilityLabel={rawText(`${item.name}, ${new Date(item.createdAt).toLocaleDateString(formatLocale())}`)} style={styles.row} onPress={() => { onPick(item); onClose(); }}>
                                <JobThumb links={links} jobId={item.jobId} />
                                <View style={styles.text}>
                                    <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                                    <Text style={styles.muted}>{new Date(item.createdAt).toLocaleDateString(formatLocale())}</Text>
                                </View>
                            </Pressable>
                        ))}
                        {next ? <Pressable accessibilityRole="button" style={styles.more} onPress={() => load(next)}><Text style={styles.moreText}>{t('libsrc.older')}</Text></Pressable> : undefined}
                    </List>
                )}
            </View>
    );
    return editorSheet ? <Modal visible presentationStyle="pageSheet" onRequestClose={onClose}>{content}</Modal> : content;
}

const makeStyles = (colors: typeof studioColors) => StyleSheet.create({
    sheet: { backgroundColor: colors.background, padding: 16, gap: 8 },
    bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
    title: { color: colors.text, fontSize: 18, fontWeight: '700', flexShrink: 1 },
    done: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
    doneText: { color: colors.accent, fontWeight: '700', fontSize: 16 },
    row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
    text: { flex: 1, gap: 2 },
    name: { color: colors.text, fontSize: 16 },
    muted: { color: colors.muted, fontSize: 13 },
    more: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    moreText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
    error: { color: colors.danger },
});
const pageStyles = makeStyles(pageColors), editorStyles = makeStyles(studioColors);
