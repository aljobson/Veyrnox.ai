import { sharedNavEnabled } from '../../../lib/sharedNav';
import { collapseMusicVideos, jobHref, withoutShots } from '../../../lib/music/video/library';
import { YourWinsCard } from '../../../components/wins/YourWinsCard';
import { categoryLabel } from '../../../lib/presetCategoryLabel';
import { CheckInEntry } from '../../../components/credits/CheckInEntry';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { celebrateFinished } from '../../../lib/celebrate';
import { ALL_CATEGORIES, ALL_TYPES, filterPresets, pickUp, presetKind, promptHref, recentCreations, type TypeFilter } from '../../../lib/explore';
import { formatNumber, plural, t } from '../../../lib/i18n';
import { templateCountLabel } from '../../../lib/templateCountLabel';
import { rawText } from '../../../lib/i18n/translate';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { fetchCatalogCached, mediaApi, type CatalogModel, type Job } from '../../../lib/media';
import { LowBalanceNote } from '../../../components/LowBalanceNote';
import { CREATOR_PROFILE_ENABLED } from '../../../lib/creatorProfile';
import { runVibeSync, vibeOffered } from '../../../lib/creatorProfileStore';
import { useVibeAnswers } from '../../../lib/useVibeAnswers';
import { subscribeVibeIdle } from '../../../lib/vibeEvents';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { rankPresets } from '../../../lib/creatorTaste';
import { cheapestCredits, isLowBalance } from '../../../lib/lowBalance';
import { useBalance } from '../../../lib/useBalance';
import { fetchPresets, type Preset } from '../../../lib/presets';
import { fetchImageTemplates, type ImageTemplate } from '../../../lib/imageTemplates';
import { audioTemplateHref, fetchAudioTemplates, type AudioTemplate } from '../../../lib/audioTemplates';
import { fetchCrunTemplateSummary } from '../../../lib/crunTemplateSummary';
import { isDirectTemplate, listedTemplates, mixKinds, withLiveCredits } from '../../../lib/exploreTemplates';
import { fetchPopularIds, templateChips, templatesFor, templatePageHref } from '../../../lib/templateFilters';
import { colors, ds, LIST_END_PADDING } from '../../../theme';
import { Button, Text, TextField, Chip, themedStyles, useThemedStyles, useAppearance } from '../../../components/ui';

import { recordHomeStart } from '../../../lib/firstGoalStore';
import { hasRealAnswer, phoneStarts } from '../../../lib/firstProfile';
import { useFirstProfile } from '../../../lib/useFirstProfile';
import { StartOption } from '../../../components/home/StartOption';
import { EntryRow } from '../../../components/home/EntryRow';
import { ExploreTemplateGrid } from '../../../components/home/ExploreTemplateGrid';
import { SwapRow } from '../../../components/home/SwapRow';
import { OddlingsBanner } from '../../../components/home/OddlingsBanner';
import { LoadingSkeleton } from '../../../components/LoadingSkeleton';

// How many templates the home shows; the rest are on the Templates screen.
// Templates shown at once on Home; Show more adds the next page (the gallery behind See all pages the same way).
const PAGE = 50;
// The type chips are always all four, so an empty type can say it is coming soon instead of vanishing.
const TYPES: readonly TypeFilter[] = [ALL_TYPES, 'image', 'video', 'audio'];
const RECENT = 6;
// Longest the start rows wait for the first-run answers before showing in the default order.
const START_ORDER_WAIT_MS = 1200;

// Explore is the home: say what to make, or start from a template, or pick up what you were making.
export default function Explore() {
    const styles = useThemedStyles(sheets);
    const { scheme } = useAppearance();
    const { api, generation, beginSessionTask } = useAuth();
    const profile = useFirstProfile();
    const router = useRouter();
    // The start order is decided once and then kept, so a row never moves under a finger: by the first-run answers when
    // they arrive, or the default order if they take longer than START_ORDER_WAIT_MS.
    const [timedOut, setTimedOut] = useState(false);
    useEffect(() => {
        if (profile.ready) return;
        const timer = setTimeout(() => setTimedOut(true), START_ORDER_WAIT_MS);
        return () => clearTimeout(timer);
    }, [profile.ready]);
    // Answers that land after the wait are ignored here, so the default order shown then stays put.
    const starts = timedOut
        ? { keys: phoneStarts(null, null), suggested: false }
        : profile.ready ? { keys: phoneStarts(profile.role, profile.goal), suggested: hasRealAnswer(profile) } : null;
    // null until the catalog arrives; only a confirmed (not stale saved) catalog, even an empty one, decides which templates are listed.
    const [catalog, setCatalog] = useState<CatalogModel[] | null>(null), [catalogConfirmed, setCatalogConfirmed] = useState(false);
    const [presets, setPresets] = useState<Preset[] | null>(null);
    const [popularIds, setPopularIds] = useState<string[]>([]);
    const [presetsFailed, setPresetsFailed] = useState(false);
    const [type, setType] = useState<TypeFilter>(ALL_TYPES);
    const balance = useBalance();
    const [category, setCategory] = useState(ALL_CATEGORIES);
    const [query, setQuery] = useState('');
    // The search box and the category row are tucked away until asked for, so the templates are what you see.
    const [searchOpen, setSearchOpen] = useState(false);
    const [categoriesOpen, setCategoriesOpen] = useState(false);
    const [jobs, setJobs] = useState<Job[]>([]);

    useEffect(() => {
        void fetchCatalogCached((models, meta) => { setCatalog(models); setCatalogConfirmed(!meta.stale); }).catch(() => {});
    }, []);

    const loadPresets = useCallback(() => {
        setPresetsFailed(false);
        fetchPresets()
            .then(setPresets)
            .catch(() => setPresetsFailed(true));
    }, []);
    useEffect(loadPresets, [loadPresets]);
    useEffect(() => {
        let live = true;
        void fetchPopularIds().then(ids => { if (live) setPopularIds(ids); });
        return () => { live = false; };
    }, []);

    // Image and audio templates come from the same lists as Create > Templates; if one fails, Explore keeps the rest.
    const [imageList, setImageList] = useState<ImageTemplate[]>([]);
    const [audioList, setAudioList] = useState<AudioTemplate[]>([]);
    const [crunPreviewCount, setCrunPreviewCount] = useState<number | null>(null);
    useEffect(() => {
        let live = true;
        fetchImageTemplates().then((list) => live && setImageList(list)).catch(() => {});
        fetchAudioTemplates().then((list) => live && setAudioList(list)).catch(() => {});
        fetchCrunTemplateSummary().then((summary) => live && setCrunPreviewCount(summary.total)).catch(() => {});
        return () => { live = false; };
    }, []);
    const models = useMemo(() => new Map((catalog ?? []).map((m) => [m.id, m])), [catalog]);
    const allTemplates = useMemo(() => presets && listedTemplates(withLiveCredits(presets, models), imageList, audioList, models, catalog && catalogConfirmed ? models : null), [presets, imageList, audioList, models, catalog, catalogConfirmed]);

    const vibe = useVibeAnswers();
    const owner = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    const jobsRunning = useRef(false), rerun = useRef(false), mounted = useRef(true);
    const vibeJobs = useRef(async () => {});
    vibeJobs.current = async () => {
        if (!CREATOR_PROFILE_ENABLED || !owner) return;
        const task = beginSessionTask();
        await runVibeSync(api, task);
        if (!mounted.current || !task.current()) return;
        // Hydrates a saved server profile for ranking when there is no local record; the visibility answer is unused.
        await vibeOffered(api, task);
    };
    const triggerVibe = useCallback(() => {
        if (jobsRunning.current) { rerun.current = true; return; }
        jobsRunning.current = true;
        void Promise.resolve().then(async () => {
            try {
                do { rerun.current = false; await vibeJobs.current(); } while (rerun.current && mounted.current);
            } finally { jobsRunning.current = false; }
        });
    }, []);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useEffect(() => {
        triggerVibe();
    }, [owner, generation, triggerVibe]);
    useFocusEffect(useCallback(() => { triggerVibe(); }, [triggerVibe]));
    useEffect(() => subscribeVibeIdle(triggerVibe), [triggerVibe]);
    // On every return, so a creation started elsewhere shows at once.
    useFocusEffect(
        useCallback(() => {
            const controller = new AbortController();
            const media = mediaApi(api);
            media
                .listJobs()
                .then((page) => {
                    // A creation that finished while you were elsewhere gets its cheer and buzz now.
                    if (controller.signal.aborted) return;
                    celebrateFinished(withoutShots(page.jobs), (id) => media.getAsset(id), controller.signal);
                    setJobs(collapseMusicVideos(page.jobs));
                })
                .catch(() => {});
            return () => controller.abort();
        }, [api]),
    );

    const typedPresets = useMemo(() => filterPresets(allTemplates ?? [], { type, category: ALL_CATEGORIES, query: '' }), [allTemplates, type]);
    const categories = useMemo(() => templateChips(typedPresets, popularIds), [typedPresets, popularIds]);
    // A chosen category the catalog later removed (its templates are gone) falls back to All instead of an empty list with no chip selected.
    const activeCategory = category === ALL_CATEGORIES || categories.length === 0 || categories.includes(category) ? category : ALL_CATEGORIES;
    const [limit, setLimit] = useState(PAGE);
    const matching = useMemo(() => {
        const ranked = rankPresets(filterPresets(templatesFor(typedPresets, activeCategory, popularIds), { type, category: ALL_CATEGORIES, query }), vibe);
        return type === ALL_TYPES && activeCategory === ALL_CATEGORIES ? mixKinds(ranked) : ranked;
    }, [typedPresets, type, activeCategory, popularIds, query, vibe]);
    useEffect(() => setLimit(PAGE), [type, activeCategory, query]);
    const shown = useMemo(() => matching.slice(0, limit), [matching, limit]);

    function pickType(next: TypeFilter) {
        setType(next);
        // A category belongs to a type, so a new type starts at All.
        setCategory(ALL_CATEGORIES);
    }
    const resume = useMemo(() => pickUp(jobs), [jobs]);
    const recent = useMemo(() => recentCreations(jobs, RECENT), [jobs]);

    function openPreset(p: Preset) {
        // Audio discovery belongs to the Audio/Music workspaces; generic Create owns only visual template prompts.
        if (presetKind(p) === 'audio') {
            router.push(audioTemplateHref({ category: p.category, modelId: p.modelId, name: p.title, prompt: p.prompt }));
            return;
        }
        // Direct image templates have no template page, so they open Create with their prompt.
        if (!isDirectTemplate(p.id)) { router.push(templatePageHref(p)); return; }
        const href = promptHref(p.modelId, p.prompt);
        router.push(p.modality.endsWith('-to-image') ? { ...href, params: { ...href.params, photoGuide: 'scene' } } : href);
    }

    const search = query.trim();
    const filtered = search.length > 0 || type !== ALL_TYPES || activeCategory !== ALL_CATEGORIES;
    // Said once when the list empties. The line on screen echoes the query; this one does not, so typing on does not repeat it.
    const noResults = !presetsFailed && presets !== null && shown.length === 0;
    useAnnouncement(noResults ? (t('explore.noMatch')) : null, { everywhere: true });
    function clearFilters() {
        setQuery('');
        setType(ALL_TYPES);
        setCategory(ALL_CATEGORIES);
    }

    const label = (j: Job) => j.music_video ? j.music_video.song_title || t('app.music.video.title') : j.label || t('edit.untitled');
    // A music video's row is its join, whose price is not the video's.
    const cost = (j: Job) => j.music_video ? t('app.music.video.title') : (j.credits > 0 ? plural('library.cost', j.credits) : t('library.costFree'));

    const searchShown = searchOpen || query.length > 0;

    return (
        <>
            <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
            <ScrollView automaticallyAdjustKeyboardInsets style={styles.scroll} contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
                <View style={styles.intro}>
                    <Text variant="title1" style={styles.pageTitle} accessibilityRole="header">
                        {t('explore.start.title')}
                    </Text>
                    <Text variant="body" style={styles.pageIntro}>
                        {t('explore.start.body')}
                    </Text>
                </View>

                <YourWinsCard />
                {/* Until the order is settled the rows hold their space unseen and untappable. */}
                <View style={[styles.startGroup, !starts && styles.unsettled]} accessibilityLabel={t('explore.start.title')} accessibilityElementsHidden={!starts} importantForAccessibility={starts ? 'auto' : 'no-hide-descendants'} pointerEvents={starts ? 'auto' : 'none'}>
                    {(starts?.keys ?? phoneStarts(null, null)).map((key, index) => {
                        // The first-run answers (ADR-0339) set the order; the first option says it is suggested.
                        const badge = index === 0 && starts?.suggested ? t('create.firstRun.suggested') : undefined;
                        const onPress = () => void recordHomeStart(api, key);
                        const divided = index > 0;
                        if (key === 'create') return <StartOption href="/create" hue="mint" key={key} onPress={onPress} style={styles.startOption} icon="sparkle" title={t('menu.create')} body={t('explore.start.create.body')} hint={t('explore.start.create.hint')} divided={divided} badge={badge} />;
                        if (key === 'audio') return <StartOption href="/audio" hue="rose" key={key} onPress={onPress} style={styles.startOption} icon="headphones" title={t(sharedNavEnabled() ? 'audioHub.music.title' : 'menu.audio')} body={t('audioHub.home.body')} hint={t('audioHub.home.hint')} divided={divided} badge={badge} />;
                        if (key === 'chat') return <StartOption href="/chat" hue="sky" key={key} onPress={onPress} style={styles.startOption} icon="chat" title={t('menu.chat')} body={t('explore.start.chat.body')} hint={t('explore.chat.hint')} divided={divided} badge={badge} />;
                        return <StartOption href="/film" hue="iris" key={key} onPress={onPress} style={styles.startOption} icon="slate" title={t('menu.film')} body={t('explore.start.film.body')} hint={t('explore.start.film.hint')} divided={divided} badge={badge} />;
                    })}
                    <StartOption href="/instruments" hue="amber" style={styles.startOption} icon="pianoKeys" title={t('instruments.title')} body={t('instruments.homeBody')} hint={t('instruments.homeHint')} divided />
                </View>
                <OddlingsBanner
                    href="/oddlings"
                    accessibilityLabel={t('explore.oddlings.title')}
                    accessibilityHint={t('explore.oddlings.hint')}
                    imageUrl="https://veyrnox.ai/oddlings/oddling-body-chaos.webp"
                    title={t('explore.heroTitle')}
                    body={t('explore.heroBody')}
                    action={t('explore.heroAction')}
                />
                <CheckInEntry unclaimedOnly />
                {balance !== null && isLowBalance(balance, cheapestCredits(presets?.filter((p) => p.available))) ? <LowBalanceNote balance={balance} /> : null}
                <View style={styles.headerRow}>
                    <View style={styles.templateHeading}>
                        <Text variant="title2" style={styles.heading} accessibilityRole="header">
                            {t('explore.templates')}
                        </Text>
                        {presets ? (
                            <Text variant="footnote" style={styles.count}>
                                {templateCountLabel({ t, plural, formatNumber }, allTemplates?.length ?? presets.length, crunPreviewCount)}
                            </Text>
                        ) : null}
                    </View>
                    <View style={styles.headerLinks}>
                        <Button
                            variant="tertiary"
                            size="md"
                            label={t('explore.searchOpen')}
                            accessibilityState={{ expanded: searchShown }}
                            onPress={() => setSearchOpen((open) => !open)}
                        />
                        <Link href="/create/presets" asChild>
                            <Button variant="tertiary" size="md" label={t('explore.seeAllShort')} accessibilityLabel={t('explore.seeAll')} />
                        </Link>
                    </View>
                </View>
                {presetsFailed ? (
                    <View style={styles.notice}>
                        <Text tone="danger" accessibilityRole="alert">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text>
                        <Button variant="secondary" size="md" label={t('recovery.retry')} onPress={loadPresets} />
                    </View>
                ) : presets === null ? (
                    <LoadingSkeleton variant="grid" />
                ) : (
                    <>
                        <SwapRow />{searchShown ? (
                            <TextField
                                label={t('explore.search')}
                                accessibilityLabel={t('explore.search')}
                                placeholder={t('explore.search')}
                                placeholderTextColor={colors.muted}
                                style={styles.search}
                                value={query}
                                onChangeText={setQuery}
                                returnKeyType="search"
                                autoCorrect={false}
                                autoFocus={searchOpen && query.length === 0}
                                clearButtonMode="while-editing"
                            />
                        ) : null}
                        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                            {TYPES.map((k) => (
                                <Chip key={k} label={t(`explore.type.${k}`)} selected={k === type} onPress={() => pickType(k)} />
                            ))}
                            {categories.length > 1 ? (
                                <Button
                                    size="md"
                                    variant="tertiary"
                                    label={activeCategory !== ALL_CATEGORIES ? categoryLabel(activeCategory) : t('explore.categories')}
                                    accessibilityState={{
                                        expanded: categoriesOpen,
                                        selected: activeCategory !== ALL_CATEGORIES,
                                    }}
                                    onPress={() => setCategoriesOpen((open) => !open)}
                                />
                            ) : null}
                        </ScrollView>
                        {categories.length > 1 && categoriesOpen ? (
                            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                                {categories.map((c) => (
                                    <Chip key={c} label={c === ALL_CATEGORIES ? t('explore.categoryAll') : categoryLabel(c)} selected={c === activeCategory} onPress={() => setCategory(c)} />
                                ))}
                            </ScrollView>
                        ) : null}
                        {shown.length === 0 ? (
                            <View style={styles.notice}>
                                <Text tone="tertiary">
                                    {search ? t('explore.noMatchQuery', { query: search }) : t('explore.noMatch')}
                                </Text>
                                {filtered ? <Button variant="secondary" size="md" label={t('common.clearFilters')} onPress={clearFilters} /> : null}
                            </View>
                        ) : (
                            <ExploreTemplateGrid shown={shown} audio={audioList} models={models} onOpen={openPreset} />
                        )}
                        {matching.length > shown.length ? (
                            <Button variant="secondary" label={t('libraryCreate.showMore')} onPress={() => setLimit((n) => n + PAGE)} />
                        ) : null}
                    </>
                )}

                {resume || recent.length > 0 ? (
                    <>
                        <Text variant="title3" style={styles.subheading} accessibilityRole="header">
                            {t('explore.recent')}
                        </Text>
                        {resume?.kind === 'making' ? (
                            <Button
                                variant="secondary"
                                size="md"
                                label={t('explore.pickUp.making', { label: label(resume.job) })}
                                onPress={() =>
                                    router.push(jobHref(resume.job))
                                }
                            />
                        ) : null}
                        <View accessibilityRole="list">
                            {recent.map((j) => (
                                <Pressable
                                    key={j.job_id}
                                    accessibilityRole="button"
                                    accessibilityLabel={rawText(`${label(j)}, ${cost(j)}`)}
                                    style={({ pressed }) => [styles.receiptLine, pressed && styles.receiptPressed]}
                                    onPress={() => router.push(jobHref(j))}
                                >
                                    <Text numberOfLines={1} style={styles.receiptLabel}>{label(j)}</Text>
                                    <Text style={styles.receiptAmount}>{cost(j)}</Text>
                                </Pressable>
                            ))}
                        </View>
                    </>
                ) : null}

                <Text variant="title3" style={styles.subheading} accessibilityRole="header">
                    {t('explore.more')}
                </Text>
                <EntryRow href="/projects" title={t('label.Projects')} />
            </ScrollView>
        </>
    );
}

const sheets = themedStyles((p, ramp) => ({
    scroll: { flex: 1, backgroundColor: p.bg },
    screen: {
        padding: ds.space.gutter,
        paddingTop: ds.space.xxl,
        paddingBottom: LIST_END_PADDING,
        gap: 16,
    },
    intro: { gap: 8, marginBottom: 4 },
    pageTitle: { color: p.textPrimary },
    pageIntro: { color: p.textSecondary, maxWidth: 520 },
    startGroup: { gap: ds.space.sm },
    unsettled: { opacity: 0 },
    startOption: { minHeight: 80 },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        marginTop: 12,
    },
    templateHeading: { flex: 1, gap: 4 },
    headerLinks: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    heading: { color: p.textPrimary },
    count: { color: p.textTertiary },
    subheading: { color: p.textTertiary, marginTop: 8 },
    receiptLine: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: ds.space.lg,
        minHeight: 44,
        paddingVertical: ds.space.md,
        borderBottomColor: p.borderSubtle,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    receiptLabel: { flex: 1, color: p.textPrimary },
    receiptAmount: { color: p.textSecondary, fontVariant: ['tabular-nums'], textAlign: 'right' },
    receiptPressed: { backgroundColor: p.surfacePressed },
    chips: { flexDirection: 'row', gap: ds.space.sm, paddingVertical: ds.space.xxs },
    // Only the chosen chip is a pill; the rest are plain words, so one thing in the row is lit.
    search: {
        ...ramp.body,
        minHeight: 44,
        color: p.textPrimary,
        backgroundColor: p.bgElevated1,
        borderColor: p.borderStrong,
        borderWidth: 1,
        borderRadius: ds.radius.sm,
        paddingHorizontal: ds.space.md,
    },
    notice: { alignItems: 'flex-start', gap: ds.space.sm, paddingVertical: ds.space.md },
}));
