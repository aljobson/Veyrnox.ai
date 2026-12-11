import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { VEY_CLEARANCE } from '../../../components/VeyMascot';
import { touchTarget } from '../../../lib/a11y';
import { plural, t } from '../../../lib/i18n';
import { fetchCatalogCached, type CatalogModel } from '../../../lib/media';
import { DIRECT_TOOLS, guidedTools, requiresSource, toolGroups, toolNeeds } from '../../../lib/toolDirectory';
import { colors } from '../../../theme';

// Models that work on a file you already have, grouped by the job they do (the web's /tools page). Each opens the same
// Create form as any other model, where the file is chosen and the price is shown before Generate.
export default function CreateTools() {
    const router = useRouter();
    const params = useLocalSearchParams<{ source?: string; mode?: string }>();
    const [models, setModels] = useState<CatalogModel[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        fetchCatalogCached((list) => setModels(list)).catch(() => setFailed(true));
    }, []);

    const source = params.source === 'image' || params.source === 'video' ? params.source : null;
    const groups = useMemo(() => toolGroups(source ? (models ?? []).filter((model) => requiresSource(model, source)) : (models ?? [])), [models, source]);
    const guided = useMemo(() => guidedTools(models ?? []), [models]);
    const lead = params.mode === 'reference'
        ? 'Choose what your reference should guide. You will pick the actual image on the next screen.'
        : source === 'image'
            ? 'Choose what to do with your photo. You will pick the actual image on the next screen.'
            : source === 'video'
                ? 'Choose what to do with your video. You will pick the actual clip on the next screen.'
                : t('toolsDir.lead');

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
            <Stack.Screen options={{ title: t('toolsDir.title') }} />
            <Text style={styles.lead}>{lead}</Text>
            {source !== 'video' && (guided.length > 0 || source === null) ? (
                <View style={styles.guidedSection}>
                    <Text style={styles.eyebrow}>GUIDED AI TOOLS</Text>
                    <Text style={styles.guidedTitle} accessibilityRole="header">Start with the result you want</Text>
                    <Text style={styles.muted}>Each shortcut opens a real mobile workflow. Review the live model and Credit price before generating.</Text>
                    {guided.map((tool) => (
                        <Pressable
                            key={tool.id}
                            accessibilityRole="button"
                            accessibilityLabel={`${tool.title}. Needs ${tool.needs}. ${plural('create.from', tool.model.credits)}`}
                            style={[styles.guidedCard, touchTarget]}
                            onPress={() => router.push({ pathname: '/create/[modelId]', params: { modelId: tool.model.id, prompt: tool.prompt } })}
                        >
                            <View style={styles.rowText}>
                                <Text style={styles.name}>✦ {tool.title}</Text>
                                <Text style={styles.muted}>{tool.blurb}</Text>
                                <Text style={styles.need}>Needs {tool.needs}</Text>
                            </View>
                            <Text style={styles.price}>{plural('create.from', tool.model.credits)} →</Text>
                        </Pressable>
                    ))}
                    {source === null ? DIRECT_TOOLS.map((tool) => (
                        <Pressable
                            key={tool.id}
                            accessibilityRole="button"
                            accessibilityLabel={`${tool.title}. Needs ${tool.needs}. ${tool.price}`}
                            style={[styles.guidedCard, touchTarget]}
                            onPress={() => router.push(tool.href)}
                        >
                            <View style={styles.rowText}>
                                <Text style={styles.name}>✦ {tool.title}</Text>
                                <Text style={styles.muted}>{tool.blurb}</Text>
                                <Text style={styles.need}>Needs {tool.needs}</Text>
                            </View>
                            <Text style={styles.price}>{tool.price} →</Text>
                        </Pressable>
                    )) : null}
                </View>
            ) : null}
            {source !== 'video' ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('faceFilters.title')} style={[styles.row, touchTarget]} onPress={() => router.push('/face-filters')}>
                    <Text style={styles.name}>{t('faceFilters.title')}</Text>
                    <Text style={styles.muted}>{t('faceFilters.lead')}</Text>
                </Pressable>
            ) : null}
            {failed && !models ? (
                <Text style={styles.error}>{t('create.loadError')}</Text>
            ) : models === null ? (
                <ActivityIndicator color={colors.accent} />
            ) : groups.length === 0 ? (
                <Text style={styles.muted}>{t('toolsDir.empty')}</Text>
            ) : (
                groups.map((g) => (
                    <View key={g.key} style={styles.group}>
                        <Text style={styles.groupTitle} accessibilityRole="header">{g.label}</Text>
                        <Text style={styles.muted}>{g.blurb}</Text>
                        {g.tools.map((m) => (
                            <Pressable
                                key={m.id}
                                accessibilityRole="button"
                                accessibilityLabel={`${m.name}. ${t('toolsDir.needs', { what: toolNeeds(m) })}. ${plural('create.from', m.credits)}`}
                                style={[styles.row, touchTarget]}
                                onPress={() => g.key === 'face-filters' ? router.push('/face-filters') : router.push({ pathname: '/create/[modelId]', params: { modelId: m.id } })}
                            >
                                <View style={styles.rowText}>
                                    <Text style={styles.name}>{m.name}</Text>
                                    <Text style={styles.muted}>{t('toolsDir.needs', { what: toolNeeds(m) })}</Text>
                                </View>
                                <Text style={styles.price}>{plural('create.from', m.credits)}</Text>
                            </Pressable>
                        ))}
                    </View>
                ))
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    body: { padding: 16, gap: 16, paddingBottom: VEY_CLEARANCE },
    lead: { color: colors.body, fontSize: 15, lineHeight: 22 },
    guidedSection: { gap: 8, paddingBottom: 4 },
    eyebrow: { color: colors.accent, fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
    guidedTitle: { color: colors.text, fontSize: 21, fontWeight: '900' },
    guidedCard: { minHeight: 92, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 13, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    need: { color: colors.muted, fontSize: 11, marginTop: 2 },
    group: { gap: 4 },
    groupTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
    rowText: { flexShrink: 1, gap: 2 },
    name: { color: colors.text, fontSize: 16 },
    price: { maxWidth: 112, color: colors.money, fontSize: 12, fontWeight: '800', textAlign: 'right' },
    muted: { color: colors.muted, fontSize: 13 },
    error: { color: colors.danger },
});
