import { rawText } from '../../../lib/i18n/translate';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { Icon, IconBadge, Text, themedStyles, useThemedStyles } from '../../../components/ui';
import { toolIcon } from '../../../lib/featureIcons';
import { plural, t } from '../../../lib/i18n';
import { fetchCatalogCached, type CatalogModel } from '../../../lib/media';
import { inputTools, toolGroups, toolNeeds, toolQualifiers } from '../../../lib/toolDirectory';
import { ds, LIST_END_PADDING } from '../../../theme';

// The web's /tools page on the phone: one card per job, in the web's order, with the job's models under it. A model
// row opens the Create form, where the file is chosen and Generate shows the exact cost.
export default function CreateTools() {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const params = useLocalSearchParams<{ source?: string; mode?: string }>();
    const [models, setModels] = useState<CatalogModel[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        fetchCatalogCached((list) => setModels(list)).catch(() => setFailed(true));
    }, []);

    // Opened from the menu there is no source and every tool shows; a tab narrows it. A reference hand-off (mode) has no tabs.
    const source = params.source === 'image' || params.source === 'video' || params.source === 'audio' ? params.source : null;
    const groups = useMemo(() => toolGroups(inputTools(models ?? [], source, params.mode), params.mode === 'reference'), [models, source, params.mode]);
    const lead = params.mode === 'reference'
        ? t('tools.choosewhatyourreferenceshouldguideYou')
        : source === 'image'
            ? t('tools.choosewhattodowithyourphoto')
            : source === 'video'
                ? t('tools.choosewhattodowithyourvideo')
                : t('toolsDir.lead');

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
            <Stack.Screen options={{ title: t('toolsDir.title') }} />
            {params.mode ? null : (
                <View style={styles.tabs} accessibilityRole="tablist">
                    {([['image', 'library.type.image'], ['video', 'library.type.video'], ['audio', 'library.type.audio']] as const).map(([id, key]) => (
                        <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: source === id }} onPress={() => router.setParams({ source: id })}
                            style={[styles.tab, source === id && styles.tabOn]}>
                            <Text variant="callout" tone="primary">{`${t(key)} · ${t('menu.tools')}`}</Text>
                        </Pressable>
                    ))}
                </View>
            )}
            <Text variant="body" tone="secondary">{lead}</Text>
            {failed && !models ? (
                <Text variant="body" tone="danger">{t('create.loadError')}</Text>
            ) : models === null ? (
                <ActivityIndicator color={styles.accentInk.color} />
            ) : groups.length === 0 ? (
                <Text variant="footnote" tone="secondary">{t('toolsDir.empty')}</Text>
            ) : groups.map((g) => { const qualifiers = toolQualifiers(g.tools); return (
                <View key={g.key} style={styles.card}>
                    <View style={styles.head}>
                        <IconBadge {...toolIcon(g.key)} />
                        <View style={styles.headText}>
                            <Text variant="bodyStrong" tone="primary" accessibilityRole="header">{g.label}</Text>
                            <Text variant="footnote" tone="secondary">{g.blurb}</Text>
                        </View>
                    </View>
                    {g.tools.map((m) => { const qualifier = qualifiers.get(m.id); return (
                        <Pressable key={m.id} accessibilityRole="button"
                            accessibilityLabel={rawText(`${m.name}${qualifier ? `, ${qualifier}` : ''}. ${t('toolsDir.needs', { what: toolNeeds(m) })}. ${plural('library.cost', m.credits)}`)}
                            onPress={() => router.push({ pathname: '/create/[modelId]', params: { modelId: m.id } })}
                            style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
                            <View style={styles.toolText}>
                                <Text variant="callout" tone="primary">{m.name}</Text>
                                {qualifier ? <Text variant="footnote" tone="secondary">{qualifier}</Text> : null}
                                <Text variant="footnote" tone="secondary">{t('toolsDir.needs', { what: toolNeeds(m) })}</Text>
                            </View>
                            <Text variant="footnote" tone="secondary" style={styles.price}>{plural('library.cost', m.credits)}</Text>
                            <Icon name="caretRight" size={16} />
                        </Pressable>
                    ); })}
                </View>
            ); })}
        </ScrollView>
    );
}

const sheets = themedStyles((p) => ({
    accentInk: { color: p.accent },
    screen: { flex: 1, backgroundColor: p.bg },
    body: { padding: ds.space.lg, gap: ds.space.md, paddingBottom: LIST_END_PADDING },
    card: { borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1, paddingHorizontal: ds.space.md, paddingVertical: ds.space.sm },
    pressed: { opacity: 0.7 },
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle },
    tabOn: { borderColor: p.accent, backgroundColor: p.bgElevated1 },
    head: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md, paddingVertical: ds.space.sm },
    headText: { flex: 1, gap: ds.space.xxs },
    tool: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, paddingVertical: ds.space.sm, borderTopWidth: 0.5, borderColor: p.borderSubtle },
    toolText: { flex: 1, gap: ds.space.xxs },
    price: { fontVariant: ['tabular-nums'] },
}));
