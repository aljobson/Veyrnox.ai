import { rawText } from '../../../lib/i18n/translate';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { Icon, Text, themedStyles, useThemedStyles } from '../../../components/ui';
import { AllToolsGrid } from '../../../components/AllToolsGrid';
import { ToolDrawing, useToolColors } from '../../../components/ToolGrid';
import { plural, t } from '../../../lib/i18n';
import { fetchCatalogCached, type CatalogModel } from '../../../lib/media';
import { DIRECT_TOOLS, guidedTools, inputTools, toolGroups, toolNeeds, toolQualifiers } from '../../../lib/toolDirectory';
import { ds, LIST_END_PADDING } from '../../../theme';

// The web's /tools page on the phone: one card per job, in the web's order, with the job's models under it. A model
// row opens the Create form, where the file is chosen and Generate shows the exact cost.
export default function CreateTools() {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const palette = useToolColors();
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    const offsets = useRef(new Map<string, number>());
    const headings = useRef(new Map<string, ComponentRef<typeof View>>());
    const showModels = (key: string) => {
        const y = offsets.current.get(key);
        if (y !== undefined) scroll.current?.scrollTo({ y, animated: false });
        const heading = headings.current.get(key);
        if (heading) AccessibilityInfo.sendAccessibilityEvent(heading, 'focus');
    };
    const params = useLocalSearchParams<{ source?: string; mode?: string }>();
    const [models, setModels] = useState<CatalogModel[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        fetchCatalogCached((list) => setModels(list)).catch(() => setFailed(true));
    }, []);

    // Opened from the menu there is no source and every tool shows; a tab narrows it. A reference hand-off (mode) has no tabs.
    const source = params.source === 'image' || params.source === 'video' || params.source === 'audio' ? params.source : null;
    const groups = useMemo(() => toolGroups(inputTools(models ?? [], source, params.mode), params.mode === 'reference'), [models, source, params.mode]);
    const guided = useMemo(() => guidedTools(models ?? []), [models]);
    const lead = params.mode === 'reference'
        ? t('tools.choosewhatyourreferenceshouldguideYou')
        : source === 'image'
            ? t('tools.choosewhattodowithyourphoto')
            : source === 'video'
                ? t('tools.choosewhattodowithyourvideo')
                : t('toolsDir.lead');

    return (
        <ScrollView ref={scroll} style={[styles.screen, { backgroundColor: palette.bg }]} contentContainerStyle={styles.body}>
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
            {!source && !params.mode && <AllToolsGrid tasks={[
                ...guided.map(tool => ({
                    key: tool.id, label: tool.title,
                    hint: t('tools.guided.needs', { what: tool.needs }) + ' ' + plural('library.cost', tool.model.credits),
                    onPress: () => router.push({ pathname: '/create/[modelId]', params: { modelId: tool.model.id, prompt: tool.prompt } }),
                })),
                ...DIRECT_TOOLS.map(tool => ({
                    key: tool.id, label: tool.title,
                    hint: t('tools.guided.needs', { what: tool.needs }) + ' ' + tool.price,
                    onPress: () => router.push(tool.href as never),
                })),
                ...groups.map(group => ({
                    key: group.key, label: group.label, hint: group.blurb, onPress: () => showModels(group.key),
                })),
            ]} />}
            <Text variant="body" tone="secondary">{lead}</Text>
            {(source === null || source === 'image') && (guided.length > 0 || source === null) ? (
                <View style={styles.guidedSection}>
                    <Text variant="caption" style={styles.eyebrow}>{t('tools.guided.kicker')}</Text>
                    <Text variant="title2" accessibilityRole="header">{t('tools.guided.title')}</Text>
                    {guided.map((tool) => (
                        <Pressable key={tool.id} accessibilityRole="button"
                            accessibilityLabel={rawText(`${tool.title}. ${t('tools.guided.needs', { what: tool.needs })} ${plural('library.cost', tool.model.credits)}`)}
                            style={({ pressed }) => [styles.guidedCard, pressed && styles.pressed]}
                            onPress={() => router.push({ pathname: '/create/[modelId]', params: { modelId: tool.model.id, prompt: tool.prompt } })}>
                            <View style={styles.toolText}>
                                <View style={styles.guidedTitle}><ToolDrawing name={tool.id} /><Text variant="callout" tone="primary">{tool.title}</Text></View>
                                <Text variant="footnote" tone="secondary">{tool.blurb}</Text>
                                <Text variant="footnote" tone="secondary">{t('tools.guided.needs', { what: tool.needs })}</Text>
                            </View>
                            <View style={styles.guidedPrice}><Text variant="footnote" style={styles.guidePrice}>{plural('library.cost', tool.model.credits)}</Text><Icon name="caretRight" size={16} /></View>
                        </Pressable>
                    ))}
                    {source === null ? DIRECT_TOOLS.map((tool) => (
                        <Pressable key={tool.id} accessibilityRole="button" accessibilityLabel={rawText(`${tool.title}. ${t('tools.guided.needs', { what: tool.needs })} ${tool.price}`)}
                            style={({ pressed }) => [styles.guidedCard, pressed && styles.pressed]} onPress={() => router.push(tool.href as never)}>
                            <View style={styles.toolText}>
                                <View style={styles.guidedTitle}><ToolDrawing name={tool.id} /><Text variant="callout" tone="primary">{tool.title}</Text></View>
                                <Text variant="footnote" tone="secondary">{tool.blurb}</Text>
                                <Text variant="footnote" tone="secondary">{t('tools.guided.needs', { what: tool.needs })}</Text>
                            </View>
                            <View style={styles.guidedPrice}><Text variant="footnote" style={styles.guidePrice}>{tool.price}</Text><Icon name="caretRight" size={16} /></View>
                        </Pressable>
                    )) : null}
                </View>
            ) : null}
            {failed && !models ? (
                <Text variant="body" tone="danger">{t('create.loadError')}</Text>
            ) : models === null ? (
                <ActivityIndicator color={styles.accentInk.color} />
            ) : groups.length === 0 ? (
                <Text variant="footnote" tone="secondary">{t('toolsDir.empty')}</Text>
            ) : groups.map((g) => { const qualifiers = toolQualifiers(g.tools); return (
                <View key={g.key} onLayout={event => offsets.current.set(g.key, event.nativeEvent.layout.y)} style={styles.card}>
                    <View style={styles.head} accessible accessibilityRole="header" accessibilityLabel={rawText(g.label)} accessibilityHint={rawText(g.blurb)} ref={node => { if (node) headings.current.set(g.key, node); else headings.current.delete(g.key); }}>
                        <ToolDrawing name={g.key} />
                        <View style={styles.headText}>
                            <Text variant="bodyStrong" tone="primary" accessibilityRole="header" accessible={false}>{g.label}</Text>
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
    body: { paddingHorizontal: 16, paddingVertical: ds.space.lg, gap: ds.space.md, paddingBottom: LIST_END_PADDING },
    guidedSection: { gap: ds.space.sm, paddingBottom: ds.space.xs },
    eyebrow: { color: p.accent, fontWeight: '700', letterSpacing: 1.4 },
    guidedTitle: { alignItems: 'flex-start', gap: ds.space.xs },
    guidedPrice: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs },
    guidedCard: { minHeight: 92, alignItems: 'stretch', justifyContent: 'space-between', gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    guidePrice: { flexShrink: 1, color: p.warning, fontWeight: '700', textAlign: 'right' },
    card: { borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1, paddingHorizontal: ds.space.md, paddingVertical: ds.space.sm },
    pressed: { opacity: 0.7 },
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    tab: { maxWidth: '100%', minHeight: 48, justifyContent: 'center', paddingHorizontal: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle },
    tabOn: { borderColor: p.accent, backgroundColor: p.bgElevated1 },
    head: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md, paddingVertical: ds.space.sm },
    headText: { flex: 1, gap: ds.space.xxs },
    tool: { minHeight: 52, alignItems: 'flex-start', gap: ds.space.sm, paddingVertical: ds.space.sm, borderTopWidth: 0.5, borderColor: p.borderSubtle },
    toolText: { gap: ds.space.xxs },
    price: { fontVariant: ['tabular-nums'] },
}));
