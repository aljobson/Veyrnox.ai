import { useOwnerProofCatalog } from '../../../lib/useOwnerProofModels';
import { useLibraryShapes } from '../../../lib/useLibraryShapes';
import { SHAPE_FILTERS, shapeMeasurementIds, type ShapeFilter } from '../../../lib/libraryView';
import { libraryItems, songHref, jobHref } from '../../../lib/music/video/library';
import { MusicVideoFacts } from '../../../components/music/video/MusicVideoFacts';
import { useMusicAvailable } from '../../../lib/music/useMusicAvailable';
import { loadJobSongCovers } from '../../../lib/music/songCovers';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { createAssetLinks, type AssetLink } from '../../../lib/libraryMedia';
import { posterFor, clearPosters } from '../../../lib/videoPoster';
import { appendPage, applyStatus, inFlightIds, mergePage } from '../../../lib/libraryPoll';
import { createReloadCoalescer, onLibraryChanged } from '../../../lib/libraryChanges';
import { Text, Button, Chip, VividCard, themedStyles, useThemedStyles } from '../../../components/ui';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { PreviewToggle } from '../../../components/library/PreviewToggle';
import { LibraryItem } from '../../../components/LibraryItem';
import { SwipeToDelete } from '../../../components/SwipeToDelete';
import { deleteConfirmMessage, editsUsing } from '../../../lib/editsUsing';
import { loadDeletedCreations, markCreationDeleted, useDeletedCreations, withoutDeleted } from '../../../lib/deletedCreations';
import { CONFIRM_TITLE, deleteCreation, deleteMessage, isAlreadyGone } from '../../../lib/deleteCreation';
import { StaleNote } from '../../../components/StaleNote';
import { appCache, getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { POLICIES, type CacheMeta } from '../../../lib/cache';
import { observe } from '../../../lib/network';
import { jobKind } from '../../../lib/jobKind';
import { KIND_FILTERS, STATE_FILTERS, expiryOf, canReuse, canSchedule, filterJobs, kindMap, readFavourites, toggled, writeFavourites, type KindFilter, type StateFilter, type View as LayoutView } from '../../../lib/libraryView';
import { fetchLibrarySync, pushFavourite, reconcileFavourites } from '../../../lib/librarySync';
import { fetchAllCatalog, fetchCatalogCached, mediaApi, type CatalogModel, type Job, type JobPage } from '../../../lib/media';
import { publishHref, askAboutHref } from '../../../lib/nextSteps';
import { creativeReuseHref } from '../../../lib/creativeReuse';
import { ds, LIST_END_PADDING } from '../../../theme';
import { t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { useLibraryAudio } from '../../../lib/useLibraryAudio';
import { retryDelayMs } from '../../../lib/retryDelay';

import { LibraryEmpty } from '../../../components/library/LibraryEmpty';
import { LoadingSkeleton } from '../../../components/LoadingSkeleton';

export default function Library() {
    const styles = useThemedStyles(sheets);
    const { api } = useAuth();
    const router = useRouter();
    const musicAvailable = useMusicAvailable();
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [next, setNext] = useState<JobPage['next']>(null);
    const [failed, setFailed] = useState(false);
    const [retryWait, setRetryWait] = useState(0);
    const [waiting, setWaiting] = useState(false);
    useEffect(() => {
        if (!waiting) return;
        const timer = setTimeout(() => setWaiting(false), retryWait);
        return () => clearTimeout(timer);
    }, [waiting, retryWait]);
    const [saved, setSaved] = useState<CacheMeta | null>(null);
    const loadingMore = useRef(false);
    const [stateFilter, setStateFilter] = useState<StateFilter>('all');
    const [shapeFilter, setShapeFilter] = useState<ShapeFilter>('all');
    const [visibleShapeIds, setVisibleShapeIds] = useState<string[]>([]);
    const [kindFilter, setKindFilter] = useState<KindFilter>('all');
    const [favOnly, setFavOnly] = useState(false);
    const [view, setView] = useState<LayoutView>('grid');
    // Shared with the creation's own screen, which can delete while this tab stays mounted behind it.
    const deleted = useDeletedCreations();
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [deleteNote, setDeleteNote] = useState<string | null>(null);
    const [favourites, setFavourites] = useState<string[]>([]);
    const [models, setModels] = useState<CatalogModel[]>([]);
    // The two Seedance 2.5 offers are hidden from the supported list (isSupported), so they come from the full catalog.
    const [publicOffers, setOffers] = useState<CatalogModel[]>([]);
    const offers = useOwnerProofCatalog(publicOffers, true);
    const kinds = useMemo(() => kindMap(models), [models]);
    const names = useMemo(() => new Map(models.map((m) => [m.id, m.name])), [models]);
    const [focused, setFocused] = useState(false);
    const [shapeRefreshKey, setShapeRefreshKey] = useState(0);
    const [active, setActive] = useState(AppState.currentState === 'active');
    const measurementIds = shapeMeasurementIds(libraryItems(jobs ?? []), { state: stateFilter, kind: kindFilter, shape: shapeFilter, favourites: favOnly ? favourites : null }, kinds, visibleShapeIds, models);
    const shapedJobs = useLibraryShapes(api, jobs ?? [], measurementIds, kinds, getCacheUser(), focused && active, shapeRefreshKey);
    const shown = useMemo(() => filterJobs(libraryItems(shapedJobs.filter(job => !deleted.includes(job.job_id))), { state: stateFilter, kind: kindFilter, shape: shapeFilter, favourites: favOnly ? favourites : null }, kinds, models), [deleted, shapedJobs, stateFilter, kindFilter, shapeFilter, favOnly, favourites, kinds, models]);

    const [unreachable, setUnreachable] = useState(false);
    const [olderFailed, setOlderFailed] = useState(false);
    const [media, setMedia] = useState<Record<string, { link: AssetLink; poster?: VideoThumbnail | null }>>({});
    const [songCovers, setSongCovers] = useState<ReadonlyMap<string, string>>(new Map());
    const links = useMemo(() => createAssetLinks({ getAsset: mediaApi(api).getAsset }), [api]);
    const retentionPending = useRef(new Set<string>());
    const unresolved = useRef(new Map<string, number>());
    const [, wakePoll] = useState(0);
    const hasWork = inFlightIds(libraryItems(jobs ?? [])).length > 0 || unresolved.current.size > 0;
    const failures = useRef(0);
    const version = useRef(0);
    const jobsRef = useRef(jobs); jobsRef.current = jobs;
    const audio = useLibraryAudio(links);
    useEffect(() => {
        const sub = AppState.addEventListener('change', value => { setActive(value === 'active'); });
        return () => sub.remove();
    }, []);
    useEffect(() => {
        const clear = () => { version.current++; links.clear(); clearPosters(); void Image.clearMemoryCache?.().catch(() => {}); unresolved.current.clear(); retentionPending.current.clear(); setMedia({}); setSongCovers(new Map()); setFavourites([]); setSaved(null); setJobs(null); setNext(null); setFocused(false); setDeletingId(null); setDeleteNote(null); };
        const unsubscribe = subscribeCacheUser(clear);
        return () => { unsubscribe(); version.current++; links.clear(); clearPosters(); };
    }, [links]);
    const resolveAsset = useCallback(async (id: string) => {
        const generation = version.current;
        const result = await links.request(id);
        if (generation !== version.current) return result;
        if (result.kind === 'cooldown') { unresolved.current.set(id, result.until); wakePoll(n => n + 1); }
        if (result.kind === 'file' || result.kind === 'held') {
            unresolved.current.delete(id);
            retentionPending.current.delete(id);
            setMedia(m => ({ ...m, [id]: { link: result } }));
            setJobs(rows => rows?.map(j => j.job_id === id ? { ...j, ...(result.kind === 'held' ? { held: true } : { has_asset: true, asset_expires_at: result.expiresAt }) } : j) ?? null);
            if (result.kind === 'file' && result.mime.startsWith('video/')) {
                void posterFor(id, result.url).then(poster => { if (generation === version.current) setMedia(m => ({ ...m, [id]: { link: result, poster } })); });
            }
        }
        return result;
    }, [links]);
    const resolveRef = useRef(resolveAsset); resolveRef.current = resolveAsset;
    const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: { item: Job }[] }) => {
        const ids = viewableItems.map(({ item }) => item.job_id);
        setVisibleShapeIds(current => current.length === ids.length && current.every((id, index) => id === ids[index]) ? current : ids);
        for (const { item } of viewableItems) {
            if (item.state === 'succeeded' && item.has_asset && !item.held && expiryOf(item).kind !== 'gone') void resolveRef.current(item.job_id);
        }
    }).current;
    useEffect(() => {
        if (!focused || !active || unreachable || !hasWork) return;
        let live = true, running = false;
        const generation = version.current;
        const current = () => live && generation === version.current;
        // Poll fast while jobs are moving, then back off (3 s -> 15 s) while nothing changes, and skip the
        // request entirely while the app is in the background.
        const POLL_MIN_MS = 3000, POLL_MAX_MS = 15000;
        let delay = POLL_MIN_MS, timer: ReturnType<typeof setTimeout> | undefined;
        const schedule = () => { if (live) timer = setTimeout(() => void tick(), delay); };
        const tick = async () => {
            if (!current()) return;
            if (running || AppState.currentState !== 'active') { schedule(); return; }
            running = true;
            const outcomes: boolean[] = [];
            let changed = false;
            try {
                // One read for a music video, not one for each of its shots.
                await Promise.all(inFlightIds(libraryItems(jobsRef.current ?? [])).map(async id => {
                    try {
                        const before = jobsRef.current?.find(j => j.job_id === id)?.state;
                        const status = await mediaApi(api).getJob(id);
                        if (!current()) return;
                        if (status.state !== before) changed = true;
                        outcomes.push(true);
                        if (status.state === 'succeeded') retentionPending.current.add(id);
                        setJobs(rows => applyStatus(rows ?? [], id, status));
                        if (status.state === 'succeeded' && jobsRef.current?.find(j => j.job_id === id)?.music_video?.part !== 'shot') unresolved.current.set(id, 0);
                    } catch { if (current()) outcomes.push(false); }
                }));
                if (!current()) return;
                await Promise.all([...unresolved.current].filter(([, until]) => Date.now() >= until).map(async ([id]) => {
                    const result = await resolveAsset(id);
                    if (result.kind !== 'cooldown') outcomes.push(result.kind !== 'none');
                }));
                if (!current()) return;
                if (outcomes.some(Boolean)) failures.current = 0;
                else if (outcomes.length) failures.current++;
                if (failures.current >= 20) setUnreachable(true);
            } finally {
                running = false;
                // Pending asset lookups retry on their own cooldown, so keep the fast cadence while any wait.
                // Failed requests also keep the fast cadence: the 20-failure "unreachable" count assumes it.
                delay = changed || unresolved.current.size > 0 || outcomes.includes(false) ? POLL_MIN_MS : Math.min(POLL_MAX_MS, Math.round(delay * 1.5));
                schedule();
            }
        };
        schedule();
        return () => { live = false; if (timer) clearTimeout(timer); };
    }, [api, focused, active, unreachable, hasWork, resolveAsset]);
    function star(jobId: string) {
        // A star on any job of a music video is a star on the video, so taking it off takes off all of them.
        const members = shown.find(job => job.job_id === jobId)?.member_ids ?? [jobId];
        const starred = members.filter(id => favourites.includes(id));
        const changed = starred.length ? starred : [jobId];
        const nextList = changed.reduce((list, id) => toggled(list, id), favourites);
        setFavourites(nextList);
        void writeFavourites(appCache, getCacheUser(), nextList);
        for (const id of changed) void pushFavourite(api, id, nextList.includes(id));
    }

    async function remove(jobId: string) {
        const generation = version.current;
        setDeletingId(jobId);
        setDeleteNote(null);
        try {
            const user = getCacheUser();
            await deleteCreation(api, jobId);
            audio.stop(jobId);
            await markCreationDeleted(jobId, user);
        } catch (err) {
            if (generation !== version.current) return;
            // Already gone is the same end state; any other refusal changed nothing and says why.
            if (isAlreadyGone(err)) { audio.stop(jobId); void markCreationDeleted(jobId, getCacheUser()); }
            else setDeleteNote(deleteMessage(err));
        } finally {
            if (generation === version.current) setDeletingId(null);
        }
    }
    const asking = useRef(false);
    // Library stays mounted behind other tabs, so a late edit check counts departures before it asks.
    const departures = useRef(0);
    useFocusEffect(useCallback(() => () => { departures.current++; }, []));
    async function confirmDelete(jobId: string) {
        if (deletingId || asking.current) return;
        asking.current = true;
        const generation = version.current, left = departures.current;
        const count = await editsUsing(api, jobId);
        asking.current = false;
        if (generation !== version.current || departures.current !== left) return;
        Alert.alert(CONFIRM_TITLE, deleteConfirmMessage(count), [
            { text: t('cinema.creatorWorkspace.cancel'), style: 'cancel' },
            { text: t('job.delete'), style: 'destructive', onPress: () => void remove(jobId) },
        ]);
    }

    const load = useCallback(async () => {
        setFailed(false);
        setWaiting(false);
        const generation = version.current;
        try {
            await loadDeletedCreations();
            // First page only is saved (labels are personal data: per user, wiped on sign-out). Older pages load live.
            const out = await appCache.swr({
                policy: POLICIES.library,
                userId: getCacheUser(),
                fetcher: async () => withoutDeleted(await observe(mediaApi(api).listJobs())),
                onData: (page) => {
                    if (generation !== version.current) return;
                    page.jobs.forEach(job => retentionPending.current.delete(job.job_id));
                    setJobs(rows => mergePage(rows ?? [], page.jobs));
                    setNext(page.next);
                },
            });
            if (generation === version.current) setSaved(out.meta);
        } catch (err) {
            if (generation === version.current) {
                const wait = retryDelayMs(err);
                setRetryWait(wait);
                setWaiting(wait > 0);
                setFailed(true);
            }
        }
    }, [api]);
    const reload = useMemo(() => createReloadCoalescer(load), [load]);

    // Pull to refresh shows its spinner for as long as the read takes.
    const [refreshing, setRefreshing] = useState(false);
    const refresh = useCallback(async () => {
        setRefreshing(true);
        try { await reload(); } finally { setRefreshing(false); setShapeRefreshKey(key => key + 1); }
    }, [reload]);
    // A creation started or finished elsewhere shows here without a pull to refresh.
    useEffect(() => onLibraryChanged(() => { void reload(); }), [reload]);

    // What is switched on in the filter row, in its own words, so an empty result can say what was asked for.
    const activeFilters = [
        kindFilter === 'video' && shapeFilter !== 'all' ? t(`videoShape.${shapeFilter}`) : null,
        kindFilter !== 'all' ? t(`library.type.${kindFilter}`) : null,
        favOnly ? t('library.type.favourites') : null,
        stateFilter !== 'all' ? t(`library.state.${stateFilter}`) : null,
    ].filter((label): label is string => label !== null);
    function clearFilters() {
        setShapeFilter('all');
        setKindFilter('all');
        setStateFilter('all');
        setFavOnly(false);
    }

    useFocusEffect(
        useCallback(() => {
            setFocused(true);
            void reload();
            const generation = version.current;
            // This phone's stars show first; with library sync on (ADR-0340) the account's list replaces them.
            const owner = getCacheUser();
            void readFavourites(appCache, owner).then(ids => { if (generation === version.current) setFavourites(ids); });
            void fetchLibrarySync(api).then(async (sync) => {
                if (sync.kind !== 'ok' || generation !== version.current || getCacheUser() !== owner) return;
                const { ids, upload } = await reconcileFavourites(appCache, owner, sync.favourites);
                if (generation === version.current && getCacheUser() === owner) setFavourites(ids);
                for (const id of upload) await pushFavourite(api, id, true);
            });
            // The model list only names and sorts what the server returned; a failed read leaves them unfiltered by type.
            fetchCatalogCached((list) => setModels(list)).catch(() => undefined);
            fetchAllCatalog().then((list) => setOffers(list.filter((m) => m.id === 'seedance-2.5-edit' || m.id === 'seedance-2.5-extend'))).catch(() => undefined);
            if (musicAvailable) void loadJobSongCovers(api).then(found => { if (generation === version.current && getCacheUser() === owner) setSongCovers(found); }, () => undefined);
            return () => { setFocused(false); };
        }, [reload, api, musicAvailable]),
    );

    async function more() {
        if (!next || loadingMore.current) return;
        loadingMore.current = true;
        setOlderFailed(false);
        const generation = version.current;
        try {
            const page = await observe(mediaApi(api).listJobs(next));
            if (generation !== version.current) return;
            page.jobs.forEach(job => retentionPending.current.delete(job.job_id));
            setJobs((j) => appendPage(j ?? [], page.jobs));
            setNext(page.next);
        } catch {
            if (generation === version.current) setOlderFailed(true);
        } finally {
            loadingMore.current = false;
        }
    }

    // Videos are small thumbnails, three across; everything else is two.
    const columns = view !== 'grid' ? 1 : kindFilter === 'video' ? 3 : 2;
    // Said once when the filters leave nothing to show.
    const narrowed = !!jobs && jobs.length > 0 && (activeFilters.length > 0 || !!next);
    const noMatch = !failed && narrowed && shown.length === 0;
    useAnnouncement(noMatch ? t(next ? 'library.noMatchOlder' : 'library.noMatch') : null, { everywhere: true });

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('label.Library') }} />
            <View style={styles.titleRow}>
                <Text variant="title2" tone="primary" style={styles.heading} accessibilityRole="header">{t('label.Library')}</Text>
                <PreviewToggle iconOnly />
                <Button variant="tertiary" size="sm" iconOnly icon={view === 'grid' ? 'textLines' : 'gridFour'} style={styles.viewButton}
                    label={t(`library.view.${view === 'grid' ? 'list' : 'grid'}`)} onPress={() => setView(view === 'grid' ? 'list' : 'grid')} />
            </View>
            <View style={styles.headerActions}>
                {musicAvailable ? <VividCard hue="purple" icon="vinylRecord" title={t('music.title')} layout="mini" style={styles.destination} accessibilityLabel={t('music.title')} onPress={() => router.push('/music' as never)} /> : null}
                <VividCard hue="orange" icon="scissors" title={t('app.library.openSmartCut')} layout="mini" style={styles.destination} accessibilityLabel={t('app.library.openSmartCut')} accessibilityHint={t('app.explore.smartCutStart')} onPress={() => router.push('/smart-cut')} />
                <VividCard hue="blue" icon="folder" title={t('library.videoFiles')} layout="mini" style={styles.destination} accessibilityLabel={t('library.videoFilesLabel')} onPress={() => router.push('/library/files')} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.barScroll} contentContainerStyle={styles.bar} accessibilityLabel={t('library.filter.type')}>
                {KIND_FILTERS.map((f) => (
                    <Chip key={f} label={t(`library.type.${f}`)} selected={kindFilter === f} onPress={() => setKindFilter(f)} />
                ))}
                {kindFilter === 'video' ? SHAPE_FILTERS.map(f => <Chip key={f} label={t(`videoShape.${f}`)} selected={shapeFilter === f} onPress={() => setShapeFilter(f)} />) : null}
                <Chip label={t('library.type.favourites')} selected={favOnly} onPress={() => setFavOnly(!favOnly)} />
                {STATE_FILTERS.filter((f) => f !== 'all').map((f) => (
                    <Chip key={f} label={t(`library.state.${f}`)} selected={stateFilter === f} onPress={() => setStateFilter(stateFilter === f ? 'all' : f)} />
                ))}
            </ScrollView>
            {deleteNote ? <Text variant="body" tone="danger" accessibilityRole="alert">{deleteNote}</Text> : null}
            {unreachable ? <View><Text variant="body" tone="danger">{t('libraryCreate.unreachable')}</Text><Button label={t('recovery.retry')} onPress={() => { failures.current = 0; setUnreachable(false); }} /></View> : null}
            {failed ? (
                <View>
                    <Text variant="body" tone="danger" accessibilityRole="alert">{t('library.loadError')}</Text>
                    <Button variant="tertiary" accessibilityRole="button" disabled={waiting} onPress={() => void load()} label={t('recovery.retry')} />
                </View>
            ) : jobs === null ? (
                <LoadingSkeleton variant={view === 'grid' ? 'cards' : 'rows'} />
            ) : (
                <FlatList
                    contentContainerStyle={styles.list}
                    key={`${view}-${columns}`}
                    numColumns={columns}
                    data={shown}
                    onViewableItemsChanged={onViewableItemsChanged}
                    viewabilityConfig={{ itemVisiblePercentThreshold: 10 }}
                    ListHeaderComponent={<StaleNote meta={saved} />}
                    keyExtractor={(j) => j.job_id}
                    onEndReached={more}
                    onRefresh={refresh}
                    refreshing={refreshing}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={styles.accentInk.color} colors={[styles.accentInk.color]} />}
                    ListEmptyComponent={
                        narrowed ? (
                            <View style={styles.noMatch}>
                                <Text variant="body" tone="tertiary">{next ? t('library.noMatchOlder') : t('library.noMatch')}</Text>
                                {activeFilters.length > 0 ? <Text variant="footnote" tone="secondary">{activeFilters.join(' · ')}</Text> : null}
                                {activeFilters.length > 0 ? <Button variant="secondary" size="md" label={t('common.clearFilters')} onPress={clearFilters} /> : null}
                            </View>
                        ) : (
                            <LibraryEmpty />
                        )
                    }
                    ListFooterComponent={
                        next ? (
                            <View>{olderFailed ? <Text variant="body" tone="danger">{t('libraryCreate.olderFailed')}</Text> : null}<Button variant="secondary" accessibilityRole="button" onPress={more} label={t(olderFailed ? 'recovery.retry' : 'library.older')} /></View>
                        ) : undefined
                    }
                    renderItem={({ item }) => {
                        const video = item.music_video;
                        const kind = jobKind(item, kinds);
                        const name = video ? video.song_title || t('app.music.video.title') : item.label || names.get(item.model_id) || item.model_name || item.model_id;
                        // As on the creation's own screen (ADR-0119): only a finished creation that has a file.
                        // A music video's card stands for several jobs, so it is deleted on its own screen.
                        // Songs owns a saved song, so it is trashed there: a Delete here would only be refused (used_by_music).
                        const song = item.music_song;
                        const onDelete = !video && !song && item.state === 'succeeded' && item.has_asset ? () => void confirmDelete(item.job_id) : undefined;
                        const row = <LibraryItem models={offers}
                            onDelete={onDelete}
                            onOpenSong={song ? () => router.push(songHref(song.id)) : undefined}
                            job={item}
                            musicVideo={!!video}
                            facts={video && focused && active && visibleShapeIds.includes(item.job_id) ? <MusicVideoFacts id={video.id} done={video.part === 'join' && item.state === 'succeeded'} /> : undefined}
                            retentionKnown={!retentionPending.current.has(item.job_id)}
                            now={now}
                            media={{ ...(video?.part === 'shot' ? {} : media[item.job_id]), coverUri: songCovers.get(item.job_id), title: name, moving: focused && active && visibleShapeIds.includes(item.job_id), audio: { playing: audio.playing === item.job_id, toggle: () => void audio.toggle(item.job_id) } }}
                            audioSeek={audio.loaded === item.job_id ? { position: audio.position, duration: audio.duration, onSeek: audio.seek } : undefined}
                            name={name}
                            kind={kind}
                            grid={view === 'grid'}
                            columns={columns}
                            starred={(item.member_ids ?? [item.job_id]).some(id => favourites.includes(id))}
                            canSchedule={!video && canSchedule(item, kinds)}
                            canAsk={kind === 'image' && item.state === 'succeeded' && item.has_asset}
                            onAsk={() => router.push(askAboutHref(item.job_id))}
                            canReuse={!video && canReuse(item, kinds)}
                            onOpen={() => router.push(jobHref(item))}
                            onStar={() => star(item.job_id)}
                            onSchedule={() => router.push(publishHref(item.job_id))}
                            onReuse={() => { if (kind) router.push(creativeReuseHref(item.job_id, kind)); }}
                        />;
                        // A two-column tile has no room to swipe; there it is long-press only.
                        if (view === 'grid' || !onDelete) return row;
                        return <SwipeToDelete label={t('job.delete')} name={name} disabled={deletingId !== null} busy={deletingId === item.job_id}
                            locked={kind === 'audio' && audio.loaded === item.job_id} onDelete={onDelete}>{row}</SwipeToDelete>;
                    }}
                />
            )}
        </View>
    );
}

const sheets = themedStyles((p) => ({
    accentInk: { color: p.accent },

    list: { paddingBottom: LIST_END_PADDING },
    barScroll: { flexGrow: 0, flexShrink: 0, marginBottom: ds.space.sm },
    bar: { flexDirection: 'row', gap: ds.space.sm },
    screen: { flex: 1, backgroundColor: p.bg, paddingHorizontal: ds.space.gutter, paddingVertical: ds.space.lg },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs },
    heading: { flex: 1, color: p.textPrimary },
    viewButton: { paddingHorizontal: 0 },
    headerActions: { flexDirection: 'row', gap: ds.space.sm, marginTop: ds.space.xs, marginBottom: ds.space.sm },
    destination: { minHeight: 68, paddingVertical: ds.space.xs, gap: ds.space.xs },
    noMatch: { alignItems: 'flex-start', gap: ds.space.sm, paddingVertical: ds.space.md },
}));
