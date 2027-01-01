import { useSwapRedirect } from '../../../lib/templateSwap/availability';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, ScrollView, View } from 'react-native';
import { Button, Chip, Text, TextField, themedStyles, useThemedStyles } from '../../../components/ui';
import { useReducedMotion } from '../../../components/ui/useReducedMotion';
import { TemplateCollage } from '../../../components/TemplateCollage';
import { TemplateCard } from '../../../components/templates/TemplateCard';
import { AudioTemplateCard } from '../../../components/templates/AudioTemplateCard';
import { ImageTemplateCard } from '../../../components/templates/ImageTemplateCard';
import { CrunTemplateCard } from '../../../components/templates/CrunTemplateCard';
import { MotionTemplateList } from '../../../components/templates/MotionTemplateList';
import { StudioProjectList } from '../../../components/templates/StudioProjectList';
import { TrendList } from '../../../components/templates/TrendList';
import { fetchImageTemplates, imageCategoriesOf, imageTemplatesIn, type ImageTemplate } from '../../../lib/imageTemplates';
import { audioCategoriesOf, audioTemplateHref, audioTemplatesIn, fetchAudioTemplates, type AudioTemplate } from '../../../lib/audioTemplates';
import { promptHref } from '../../../lib/explore';
import { templatesWithCatalogModel, withLiveCredits } from '../../../lib/exploreTemplates';
import { priceLines } from '../../../lib/catalogPages';
import { fetchCatalogCached, type CatalogModel } from '../../../lib/media';
import { plural, t } from '../../../lib/i18n';
import { templateCountLabel } from '../../../lib/templateCountLabel';
import { categoryLabel } from '../../../lib/presetCategoryLabel';
import { fetchPresets, searchPresets, themeTitle, type Preset } from '../../../lib/presets';
import { templateParams } from '../../../lib/templateHandoff';
import { fetchPopularIds, templateChips, templatesFor, previewRatio, templatePageHref } from '../../../lib/templateFilters';
import { rankPresets } from '../../../lib/creatorTaste';
import { useVibeAnswers } from '../../../lib/useVibeAnswers';
import { CRUN_SUBJECT_FILTERS, CRUN_TEMPLATE_PROVIDERS, CRUN_TEMPLATE_PROVIDER_NAMES, crunTemplatesForSubject, fetchCrunTemplateCatalog, type CrunSubjectFilter, type CrunTemplateCatalog, type CrunTemplateProvider } from '../../../lib/crunTemplateSummary';
import { tilesOnScreen } from '../../../lib/tilesOnScreen';
import { LoadingSkeleton } from '../../../components/LoadingSkeleton';

type TemplateKind = 'video' | 'image' | 'trends' | 'motion' | 'projects' | 'audio' | 'crun';
const KINDS: readonly TemplateKind[] = ['video', 'image', 'trends', 'motion', 'projects', 'crun'];
// Kling's own previews are about 16 MB each and its covers several MB, so that list plays one preview at a time and
// prepares about a screen of tiles either side. Every other list has small files.
const HEAVY_PROVIDER: CrunTemplateProvider = 'kling';
const CRUN_LIST_WINDOW = { initialNumToRender: 3, maxToRenderPerBatch: 2, windowSize: 3 } as const;
const ROUTABLE_KINDS: readonly TemplateKind[] = [...KINDS, 'audio'];

export default function Templates() {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const params = useLocalSearchParams<{ unavailable?: string | string[]; kind?: string | string[] }>();
    const [presets, setPresets] = useState<Preset[] | null>(null);
    const [popular, setPopular] = useState<string[]>([]);
    const [failed, setFailed] = useState(false);
    const [query, setQuery] = useState('');
    const [chip, setChip] = useState('ALL');
    const [limit, setLimit] = useState(50);
    const [playing, setPlaying] = useState<string | null>(null);
    // Video templates preview by themselves while at least half on screen (muted, looping); a tap pauses or resumes one tile.
    // The tile the person started plays while any of it shows, and with Reduce Motion on it is the only one that plays.
    const reduced = useReducedMotion();
    const [started, setStarted] = useState<string | null>(null);
    const [visible, setVisible] = useState<ReadonlySet<string>>(new Set()), [paused, setPaused] = useState<ReadonlySet<string>>(new Set());
    const [focused, setFocused] = useState(true), [appActive, setAppActive] = useState(true);
    const previewing = (id: string) => focused && appActive && (id === started || (!reduced && visible.has(id) && !paused.has(id)));
    // One at a time: the tile the person started, or last paused while it is on screen, otherwise the first that is not paused.
    const heavyLead = started ?? (playing !== null && visible.has(playing) ? playing : [...visible].find(id => !paused.has(id)));
    const previewingCrun = (id: string) => previewing(id) && (crunProvider !== HEAVY_PROVIDER || id === heavyLead);
    const toggle = (id: string, pausing: boolean) => {
        setPaused(current => new Set(pausing ? [...current, id] : [...current].filter(other => other !== id)));
        setPlaying(id);
        setStarted(pausing ? null : id);
    };
    // A clip that cannot load keeps its poster and the next tile takes over.
    const failCrun = (id: string) => {
        const drop = (current: string | null) => current === id ? null : current;
        setPaused(current => new Set([...current, id])); setPlaying(drop); setStarted(drop);
    };
    const viewable = useRef(tilesOnScreen((item: { id: string; catalogId?: string }) => item.catalogId ?? item.id, setVisible,
        showing => setStarted(id => id !== null && showing.has(id) ? id : null))).current;
    const [attempt, setAttempt] = useState(0);
    // Video, image and audio templates are separate lists behind a switch, never mixed in one grid.
    const [kind, setKind] = useState<TemplateKind>(ROUTABLE_KINDS.includes(params.kind as TemplateKind) ? params.kind as TemplateKind : 'video');
    const [images, setImages] = useState<ImageTemplate[] | null>(null);
    const [imagesFailed, setImagesFailed] = useState(false);
    const [imageChip, setImageChip] = useState('ALL');
    const [audio, setAudio] = useState<AudioTemplate[] | null>(null);
    const [audioFailed, setAudioFailed] = useState(false);
    const [audioChip, setAudioChip] = useState('ALL');
    const [crunProvider, setCrunProvider] = useState<CrunTemplateProvider>('kling');
    const crunProviderRef = useRef<CrunTemplateProvider>('kling');
    const [crun, setCrun] = useState<CrunTemplateCatalog | null>(null);
    const [crunFailed, setCrunFailed] = useState(false);
    const [crunLoadingMore, setCrunLoadingMore] = useState(false);
    const [crunSubject, setCrunSubject] = useState<CrunSubjectFilter>('all');
    const [catalog, setCatalog] = useState<CatalogModel[] | null>(null);
    const legacyAudio = (Array.isArray(params.kind) ? params.kind[0] : params.kind) === 'audio';
    useEffect(() => { if (legacyAudio) router.replace('/audio'); }, [legacyAudio, router]);
    // A saved copy older than its freshness window gives prices but does not decide what is listed (the network has not confirmed it).
    const [catalogConfirmed, setCatalogConfirmed] = useState(false);
    const vibe = useVibeAnswers(attempt);
    useEffect(() => {
        let live = true; setFailed(false);
        fetchPresets().then(value => { if (live) setPresets(value); }).catch(() => { if (live) setFailed(true); });
        fetchPopularIds().then(value => { if (live) setPopular(value); });
        return () => { live = false; };
    }, [attempt]);
    useEffect(() => {
        if (kind !== 'audio' && kind !== 'image' && kind !== 'video') return;
        let live = true;
        // Video cards are priced from it too. Audio templates carry no price; the card shows the catalog price of the template's model when it is listed.
        // The same catalog hides a template whose model is switched off, so Images needs it too. If it never arrives nothing is hidden.
        fetchCatalogCached((list, meta) => { if (live) { setCatalog(list); setCatalogConfirmed(!meta.stale); } }).catch(() => { /* Cards stay without a price. */ });
        return () => { live = false; };
    }, [kind, attempt]);
    useEffect(() => {
        if (kind !== 'audio') return;
        let live = true; setAudioFailed(false);
        fetchAudioTemplates().then(value => { if (live) setAudio(value); }).catch(() => { if (live) setAudioFailed(true); });
        return () => { live = false; };
    }, [kind, attempt]);
    useEffect(() => {
        if (kind !== 'image') return;
        let live = true; setImagesFailed(false);
        fetchImageTemplates().then(value => { if (live) setImages(value); }).catch(() => { if (live) setImagesFailed(true); });
        return () => { live = false; };
    }, [kind, attempt]);
    useEffect(() => {
        if (kind !== 'crun') return;
        let live = true;
        crunProviderRef.current = crunProvider;
        setCrun(null); setCrunFailed(false); setCrunLoadingMore(false); setPlaying(null);
        fetchCrunTemplateCatalog(crunProvider).then(value => { if (live) setCrun(value); }).catch(() => { if (live) setCrunFailed(true); });
        return () => { live = false; };
    }, [kind, crunProvider, attempt]);
    useFocusEffect(useCallback(() => { setFocused(true); return () => { setFocused(false); setPlaying(null); }; }, []));
    useEffect(() => { const sub = AppState.addEventListener('change', state => { setAppActive(state === 'active'); if (state !== 'active') setPlaying(null); }); return () => sub.remove(); }, []);
    useEffect(() => { setLimit(50); setPlaying(null); setPaused(new Set()); }, [chip, query, kind, audioChip]);
    useEffect(() => { setStarted(null); }, [focused, appActive, chip, query, kind, crunProvider, crunSubject]);
    const chips = useMemo(() => templateChips(presets ?? [], popular), [presets, popular]);
    const liveModels = useMemo(() => catalog ? new Map(catalog.map(m => [m.id, m])) : null, [catalog]);
    const shown = useMemo(() => searchPresets(templatesFor(rankPresets(withLiveCredits(presets ?? [], liveModels), vibe), chip, popular), query), [presets, liveModels, vibe, chip, popular, query]);
    const unavailableId = Array.isArray(params.unavailable) ? params.unavailable[0] : params.unavailable;
    useSwapRedirect(unavailableId);
    const unavailablePreset = presets?.find(p => p.id === unavailableId);
    const known = useMemo(() => catalog && catalogConfirmed ? new Map(catalog.map(m => [m.id, m])) : null, [catalog, catalogConfirmed]);
    const audioListed = useMemo(() => templatesWithCatalogModel(audio ?? [], known), [audio, known]);
    // A category whose templates the catalog later removed falls back to All instead of leaving an empty list behind no chip.
    const audioCategory = audioChip === 'ALL' || audioCategoriesOf(audioListed).includes(audioChip) ? audioChip : 'ALL';
    const audioShown = useMemo(() => {
        const words = query.trim().toLowerCase();
        return audioTemplatesIn(audioListed, audioCategory).filter(a => !words || a.name.toLowerCase().includes(words) || a.prompt.toLowerCase().includes(words));
    }, [audioListed, audioCategory, query]);
    const imagesListed = useMemo(() => templatesWithCatalogModel(images ?? [], known), [images, known]);
    const imageCategory = imageChip === 'ALL' || imageCategoriesOf(imagesListed).includes(imageChip) ? imageChip : 'ALL';
    const imagesShown = useMemo(() => imageTemplatesIn(imagesListed, imageCategory, query), [imagesListed, imageCategory, query]);
    const audioCredits = useMemo(() => new Map((catalog ?? []).map(m => [m.id, priceLines(m)[0]?.credits])), [catalog]);
    const imageCredits = audioCredits;
    const openAudio = (a: AudioTemplate) => router.push(audioTemplateHref(a));
    const openImage = (i: ImageTemplate) => {
        const href = promptHref(i.modelId, i.prompt);
        router.push({ ...href, params: { ...href.params, ...templateParams({ title: i.name, needs: null, posterUrl: i.previewUrl }), tmodel: i.modelId, photoGuide: 'scene' } });
    };
    const retry = <View><Text tone="danger">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button label={t('recovery.retry')} onPress={() => setAttempt(n => n + 1)} /></View>;
    const empty = <Text tone="secondary">{t(query ? 'presets.nomatchingeffects' : 'presets.notemplatesavailablerightnow')}</Text>;
    const open = (p: Preset) => { setPlaying(null); router.push(templatePageHref(p)); };
    const openCrun = (item: CrunTemplateCatalog['templates'][number]) => router.push({ pathname: '/create/catalog-template', params: {
        provider: crunProvider, catalogId: item.catalogId, name: item.name, subject: item.subjectCategory,
        min: String(item.minInputCount), max: String(item.maxInputCount), credits: String(item.credits ?? ''), prices: JSON.stringify(item.prices),
        guidance: JSON.stringify([item.inputRequirement, ...item.requirements.filter(part => /recommended image types|image count|attention/i.test(part.label)).map(part => `${part.label}: ${part.value}`)].filter(Boolean).slice(0, 3)),
    } } as never);
    const loadMoreCrun = async () => {
        if (!crun || crun.templates.length >= crun.total || crunLoadingMore) return;
        const selectedProvider = crunProvider;
        setCrunLoadingMore(true); setCrunFailed(false);
        try {
            const next = await fetchCrunTemplateCatalog(selectedProvider, crun.page + 1);
            setCrun(current => {
                if (!current || current.provider !== selectedProvider) return current;
                const byId = new Map([...current.templates, ...next.templates].map(item => [item.catalogId, item]));
                return { ...next, templates: [...byId.values()] };
            });
        } catch { if (crunProviderRef.current === selectedProvider) setCrunFailed(true); }
        finally { if (crunProviderRef.current === selectedProvider) setCrunLoadingMore(false); }
    };
    const crunProviderTabs = <ScrollView horizontal contentContainerStyle={styles.chips} accessibilityRole="tablist" accessibilityLabel={t('crunTemplates.providerLabel')}>
        {CRUN_TEMPLATE_PROVIDERS.map(item => <Chip key={item} selected={crunProvider === item} accessibilityRole="tab" accessibilityState={{ selected: crunProvider === item }} label={CRUN_TEMPLATE_PROVIDER_NAMES[item]} onPress={() => { crunProviderRef.current = item; setCrunProvider(item); }} />)}
    </ScrollView>;
    const crunSubjectTabs = <ScrollView horizontal contentContainerStyle={styles.chips} accessibilityRole="tablist" accessibilityLabel={t('crunTemplates.subject.filterLabel')}>
        {CRUN_SUBJECT_FILTERS.map(item => <Chip key={item} selected={crunSubject === item} accessibilityRole="tab" accessibilityState={{ selected: crunSubject === item }} label={t(`crunTemplates.subject.filter.${item}`)} onPress={() => setCrunSubject(item)} />)}
    </ScrollView>;
    if (legacyAudio) return <View style={styles.screen}><ActivityIndicator /></View>;
    return <View style={styles.screen}>
        <Stack.Screen options={{ title: t('presets.templates') }} />
        <Text variant="title1" accessibilityRole="header">{t('presets.templates')}</Text>
        {unavailableId ? <Text accessibilityLiveRegion="assertive">{unavailablePreset ? t('presets.isnotavailablerightnow', { value1: unavailablePreset.title }) : t('presets.thattemplateisnotavailablerightnow')}</Text> : null}
        <View style={styles.kinds} accessibilityRole="tablist" accessibilityLabel={t('templates.kind.label')}>
            {KINDS.map(k => <Chip key={k} selected={kind === k} accessibilityRole="tab" accessibilityState={{ selected: kind === k }} label={t(`templates.kind.${k}`)} onPress={() => { setKind(k); setQuery(''); }} />)}
        </View>
        {kind === 'motion' ? <MotionTemplateList />
        : kind === 'projects' ? <StudioProjectList />
        : kind === 'trends' ? <TrendList />
        : kind === 'crun' ? (crunFailed && crun === null ? <View>{crunProviderTabs}{retry}</View>
            : crun === null ? <View>{crunProviderTabs}<LoadingSkeleton variant="grid" /></View> : <FlatList key={`crun-${crunProvider}`} {...CRUN_LIST_WINDOW} {...viewable} extraData={`${focused}${appActive}${visible.size}${paused.size}${reduced}${started}${heavyLead ?? ''}`} data={crunTemplatesForSubject(crun.templates, crunSubject)} numColumns={2} keyExtractor={item => item.catalogId} contentContainerStyle={styles.list}
                ListHeaderComponent={<View style={styles.header}>{crunProviderTabs}{crunSubjectTabs}<Text>{t('crunTemplates.count', { loaded: crun.templates.length, total: crun.total })}</Text></View>}
                ListFooterComponent={<View style={styles.footer}>{crunFailed ? <Text tone="danger">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text> : null}{crun.templates.length < crun.total ? <Button disabled={crunLoadingMore} label={crunLoadingMore ? t('common.loading') : t('crunTemplates.loadMore')} onPress={() => void loadMoreCrun()} /> : null}</View>}
                onEndReachedThreshold={0.4}
                ListEmptyComponent={<Text tone="secondary">{t(crun.templates.length < crun.total ? 'crunTemplates.subject.empty' : 'crunTemplates.subject.emptyComplete')}</Text>}
                onEndReached={() => void loadMoreCrun()}
                renderItem={({ item }) => <CrunTemplateCard template={item} playing={previewingCrun(item.catalogId)} onPlay={() => toggle(item.catalogId, previewingCrun(item.catalogId))} onFail={() => failCrun(item.catalogId)} onUse={() => openCrun(item)} />} />)
        : kind === 'image' ? (imagesFailed ? retry
            : images === null ? <LoadingSkeleton variant="grid" /> : <FlatList key="image" data={imagesShown} numColumns={2} keyExtractor={i => i.id} contentContainerStyle={styles.list}
                ListHeaderComponent={<View style={styles.header}>
                    <TextField accessibilityLabel={t('libraryCreate.searchTemplates')} placeholder={t('libraryCreate.searchTemplates')} value={query} onChangeText={setQuery} />
                    <ScrollView horizontal contentContainerStyle={styles.chips}>{['ALL', ...imageCategoriesOf(imagesListed)].map(c => <Chip key={c} selected={imageCategory === c} accessibilityState={{ selected: imageCategory === c }} label={c === 'ALL' ? t('explore.type.all') : themeTitle(c)} onPress={() => setImageChip(c)} />)}</ScrollView>
                </View>}
                ListEmptyComponent={empty}
                renderItem={({ item }) => <ImageTemplateCard template={item} credits={imageCredits.get(item.modelId)} onOpen={() => openImage(item)} />} />)
        : kind === 'audio' ? (audioFailed ? <View><Text tone="danger">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button label={t('recovery.retry')} onPress={() => setAttempt(n => n + 1)} /></View>
            : audio === null ? <LoadingSkeleton variant="list" /> : <FlatList key="audio" data={audioShown} keyExtractor={a => a.id} contentContainerStyle={styles.list}
                ListHeaderComponent={<View style={styles.header}>
                    <TextField accessibilityLabel={t('libraryCreate.searchTemplates')} placeholder={t('libraryCreate.searchTemplates')} value={query} onChangeText={setQuery} />
                    <ScrollView horizontal contentContainerStyle={styles.chips}>{['ALL', ...audioCategoriesOf(templatesWithCatalogModel(audio ?? [], known))].map(c => <Chip key={c} selected={audioCategory === c} accessibilityState={{ selected: audioCategory === c }} label={c === 'ALL' ? t('audioTemplates.all') : categoryLabel(c)} onPress={() => setAudioChip(c)} />)}</ScrollView>
                </View>}
                ListEmptyComponent={<Text tone="secondary">{t(query ? 'presets.nomatchingeffects' : 'presets.notemplatesavailablerightnow')}</Text>}
                renderItem={({ item }) => <AudioTemplateCard template={item} style={styles.audioCard} credits={audioCredits.get(item.modelId)} playing={playing === `audio:${item.id}`} onPlay={() => setPlaying(id => id === `audio:${item.id}` ? null : `audio:${item.id}`)} onOpen={() => { setPlaying(null); openAudio(item); }} />} />)
        : failed ? <View><Text tone="danger">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button label={t('recovery.retry')} onPress={() => setAttempt(n => n + 1)} /></View>
            : presets === null ? <LoadingSkeleton variant="grid" /> : <FlatList key="video" {...viewable} extraData={`${focused}${appActive}${visible.size}${paused.size}${reduced}${started}`} data={shown.slice(0, limit)} numColumns={2} keyExtractor={p => p.id} contentContainerStyle={styles.list}
                ListHeaderComponent={<View style={styles.header}>
                    <Text>{templateCountLabel({ t, plural }, shown.length)}</Text>
                    <TextField accessibilityLabel={t('libraryCreate.searchTemplates')} placeholder={t('libraryCreate.searchTemplates')} value={query} onChangeText={setQuery} />
                    <ScrollView horizontal contentContainerStyle={styles.chips}>{chips.map(c => <Chip key={c} selected={chip === c} accessibilityState={{ selected: chip === c }} label={c === 'ALL' ? t('explore.type.all') : c === 'NEW' ? t('explore.new') : c === 'POPULAR' ? t('libraryCreate.popular') : themeTitle(c)} onPress={() => setChip(c)} />)}</ScrollView>
                    {chip === 'ALL' && !query.trim() ? <TemplateCollage presets={shown.filter(p => p.posterUrl).slice(0, 24)} isTall={p => previewRatio(p) < 1} onOpen={open} /> : null}
                </View>}
                ListEmptyComponent={<Text tone="secondary">{t(query ? 'presets.nomatchingeffects' : 'presets.notemplatesavailablerightnow')}</Text>}
                ListFooterComponent={shown.length > limit ? <Button label={t('libraryCreate.showMore')} onPress={() => setLimit(n => n + 50)} /> : undefined}
                renderItem={({ item }) => <TemplateCard preset={item} playing={previewing(item.id)} onPlay={() => toggle(item.id, previewing(item.id))} onOpen={() => open(item)} />} />}
    </View>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg, padding: 16 }, kinds: { flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' }, list: { paddingBottom: 80 }, header: { gap: 12 }, footer: { gap: 8, paddingVertical: 16 }, chips: { gap: 8 }, audioCard: { marginVertical: 4 } }));
