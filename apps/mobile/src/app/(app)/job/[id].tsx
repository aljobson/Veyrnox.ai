import { settleFilmJob } from '../../../lib/filmGenerationReturns';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { FRAME_MODEL_ID, SEEDANCE_REFERENCE_MODEL_ID, submittedHref, type RetiredModel } from '../../../lib/submittedRequests';
import { useHandoffScope } from '../../../lib/useHandoffScope';
import { subscribeCacheUser } from '../../../lib/appCache';
import { GeneratedChip } from '../../../components/library/GeneratedChip';
import { ApiError } from '../../../lib/api';
import { FacelessSoundCard } from '../../../components/FacelessSoundCard';
import { GenerationProgress } from '../../../components/GenerationProgress';
import { Shimmer } from '../../../components/LoadingSkeleton';
import { Text, Button, ToolGrid, themedStyles, useThemedStyles } from '../../../components/ui';
import { useReducedMotion } from '../../../components/ui/useReducedMotion';
import { Image } from 'expo-image';
import { InlineMedia } from '../../../components/InlineMedia';
import { Link, Stack, useLocalSearchParams, useRouter, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { VeyCharacter } from '../../../components/VeyCharacter';
import { JobProvenance } from '../../../components/JobProvenance';
import { StemList } from '../../../components/StemList';
import { songHref } from '../../../lib/music/video/library';
import { videoGateway } from '../../../lib/music/video/client';
import { findJoinedVideo, JOIN_MODEL_ID } from '../../../lib/music/video/jobLookup';
import { deleteConfirmMessage, editsUsing } from '../../../lib/editsUsing';
import { markCreationDeleted } from '../../../lib/deletedCreations';
import { getCacheUser } from '../../../lib/appCache';
import { CONFIRM_TITLE, deleteCreation, deleteMessage, isAlreadyGone } from '../../../lib/deleteCreation';
import { HoldToConfirmButton } from '../../../components/HoldToConfirmButton';
import { captureCelebrationAccount, afterCelebration, celebrateOutput, type CelebrationResult } from '../../../lib/celebrate';
import { settleFirstMilestones } from '../../../lib/milestoneHistory';
import { REVIEW_ASK_DELAY_MS, claimReviewAsk, shouldAskForReview } from '../../../lib/reviewAsk';
import { loadReviewAsk } from '../../../lib/storeReview';
import { retentionOf, type Retention } from '../../../lib/libraryView';
import { mediaApi, waitForJob, type Job, type JobState } from '../../../lib/media';
import { failedJobFallback, failedJobMessage } from '../../../lib/failedJob';
import { askAboutHref, editHref, makeAnotherHref, nextStepsFor, publishHref } from '../../../lib/nextSteps';
import { creativeReuseHref, kindForMime } from '../../../lib/creativeReuse';
import { saveOutput, shareOutput } from '../../../lib/output';
import { ds } from '../../../theme';
import { plural, t, formatLocale } from '../../../lib/i18n';

import { cancelErrorKey, cancelJob, getCancelStatus, type CancelStatus } from '../../../lib/cancelJob';

// Embedded renderers without navigation focus support still clean up on unmount.
const useRatingFocusEffect = useFocusEffect ?? ((effect: () => void | (() => void)) => useEffect(effect, [effect]));
// Only the leave event is used; the stack's own event map does not name it, so the shape is stated here.
type LeaveEvents = { addListener: (event: 'beforeRemove', listener: () => void) => () => void };
const useRatingNavigation = (): LeaveEvents | undefined => useNavigation?.<LeaveEvents>();

// Catalog keys, looked up when shown.
const LABEL: Record<JobState, string> = {
    queued: 'job.queued',
    running: 'job.running',
    succeeded: 'job.succeeded',
    failed: 'job.failedPlain',
};

export default function JobScreen() {
    const styles = useThemedStyles(sheets);
    const reduced = useReducedMotion();
    const { id, followup, fromCreate, autoplay } = useLocalSearchParams<{ id: string; followup?: string; fromCreate?: string; autoplay?: string }>();
    const autoplayOnce = useRef(autoplay === '1');
    const { api } = useAuth();
    const beginHandoff = useHandoffScope();
    const router = useRouter();
    // Read by the delayed rating ask; kept out of the effect's dependencies so a new router object cannot restart the poll.
    const routerRef = useRef(router);
    routerRef.current = router;
    const [state, setState] = useState<JobState>('queued');
    // Set when this job joins, or may join, a music video: its refund is the join's alone, and the shots stay charged.
    const [joinUnsure, setJoinUnsure] = useState(false);
    // The look-up may end behind another screen, which must not be replaced: the video opens when this one is in front.
    const joinedVideo = useRef<string | null>(null);
    // The music video that a finished file is the join of: its shots and receipt are one tap away.
    const [videoOf, setVideoOf] = useState<string | null>(null);
    const inFront = useRef(true);
    const openJoinedVideo = useCallback(() => {
        if (!inFront.current || !joinedVideo.current) return;
        const video = joinedVideo.current;
        joinedVideo.current = null;
        routerRef.current.replace({ pathname: '/music/videos/[id]', params: { id: video } });
    }, []);
    useRatingFocusEffect(useCallback(() => { inFront.current = true; openJoinedVideo(); return () => { inFront.current = false; }; }, [openJoinedVideo]));
    const [failedJob, setFailedJob] = useState<Pick<Job, 'error_code' | 'refunded' | 'credits'> | null>(null);
    const [asset, setAsset] = useState<{ url: string; mime: string } | null>(null);
    // A stem-splitting job has six tracks instead of one file.
    const [stems, setStems] = useState<string[]>([]);
    const [modelId, setModelId] = useState<string | null>(null);
    // Songs owns a saved song: it is opened there, and Delete here would only be refused (used_by_music).
    const [song, setSong] = useState<string | null>(null);
    const [retired, setRetired] = useState<RetiredModel | undefined>(undefined);
    const [lookup, setLookup] = useState<'pending' | 'file' | 'held' | 'missing' | 'failed'>('pending');
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);
    const [held, setHeld] = useState(false);
    const [expiresAt, setExpiresAt] = useState<string | null>(null);
    const [error, setError] = useState(false);
    const [pollEnded, setPollEnded] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [note, setNote] = useState<string | null>(null);
    useAnnouncement(note);
    const [acting, setActing] = useState<'save' | 'share' | null>(null);
    const [deleting, setDeleting] = useState(false);

    const [cancelStatus, setCancelStatus] = useState<CancelStatus | null>(null);
    const [cancelNote, setCancelNote] = useState<string | null>(null);
    const [cancelling, setCancelling] = useState(false);
    const [cancelledCredits, setCancelledCredits] = useState<number | null>(null);
    const cancelBusy = useRef(false);
    const statusVersion = useRef(0);
    const ratingAbort = useRef<AbortController | null>(null);
    const [resultReady, setResultReady] = useState(false);
    const [review, setReview] = useState<CelebrationResult | null>(null);
    const ratingOwed = useRef(false);
    const outputReady = useCallback(() => setResultReady(true), []);
    useEffect(() => {
        const signal = ratingAbort.current?.signal;
        if (!resultReady || !review || !signal || signal.aborted) return;
        return afterCelebration(review, REVIEW_ASK_DELAY_MS, signal, () => { ratingOwed.current = true; });
    }, [resultReady, review]);
    // Once the result has been seen, the ask waits until the person leaves this screen, so it never covers the result
    // (QA: it opened over a result that was still arriving). Leaving forward (share, edit) keeps it owed.
    const navigation = useRatingNavigation();
    useEffect(() => navigation?.addListener('beforeRemove', () => {
        if (!ratingOwed.current) return;
        ratingOwed.current = false;
        if (claimReviewAsk()) setTimeout(() => routerRef.current.push('/rate'), 0);
    }), [navigation]);
    // Losing focus cancels only the rating continuation; polling keeps its original lifecycle.
    useRatingFocusEffect(useCallback(() => () => ratingAbort.current?.abort(), []));

    useEffect(() => {
        setError(false); setPollEnded(false); setJoinUnsure(false);
        joinedVideo.current = null;
        setVideoOf(null); setSong(null);
        setFailedJob(null);
        setHeld(false); setAsset(null); setStems([]); setExpiresAt(null); setLookup('pending');
        setResultReady(false);
        setReview(null);
        ratingOwed.current = false;
        setCancelStatus(null);
        const controller = new AbortController();
        const ratingController = new AbortController();
        ratingAbort.current = ratingController;
        const unsubscribe = subscribeCacheUser(() => {
            controller.abort(); ratingController.abort(); ratingOwed.current = false; setAsset(null); setStems([]); setHeld(false); setExpiresAt(null); setLookup('pending');
            setFailedJob(null);
            void Image.clearMemoryCache?.().catch(() => {});
        });
        const media = mediaApi(api);
        // Only a creation you waited for gets the buzz; opening a finished one from the library does not.
        // A result opened from Create's own result card is the first win the person just waited for (QA-006).
        const celebrationAccount = captureCelebrationAccount();
        let waited = fromCreate === '1';
        waitForJob(media, id, (nextState) => {
            if (controller.signal.aborted) return;
            if (nextState === 'queued' || nextState === 'running') waited = true;
            setState(nextState);
            const version = ++statusVersion.current;
            if (nextState !== 'queued') { setCancelStatus(null); return; }
            if (cancelBusy.current) return;
            void getCancelStatus(api, id).then((status) => {
                if (!controller.signal.aborted && version === statusVersion.current) setCancelStatus(status);
            });
        }, controller.signal)
            .then(async (final) => {
                if (controller.signal.aborted) return;
                if (final === 'queued' || final === 'running') { setPollEnded(true); return; }
                void settleFilmJob(id, final, undefined, () => !controller.signal.aborted);
                // The file link is asked for while the job record is read, not after it: the two do not depend on each other.
                const assetRequest = final === 'succeeded' ? media.getAsset(id) : null;
                assetRequest?.catch(() => {});
                // The model lets a failed job offer "Try again" on the same model.
                const job = await media.getJob(id).catch(() => null);
                if (controller.signal.aborted) return;
                const owner = getCacheUser();
                const lookUp = () => owner ? findJoinedVideo(videoGateway(api, owner), id) : Promise.resolve({ kind: 'unknown' as const });
                // A finished file is true whatever the look-up says, so it never waits for it. Only a refund has to.
                if (job?.model_id === JOIN_MODEL_ID && final === 'succeeded') {
                    void lookUp().then(found => { if (!controller.signal.aborted && found.kind === 'video') setVideoOf(found.id); });
                } else if (job?.model_id === JOIN_MODEL_ID) {
                    const found = await lookUp();
                    if (controller.signal.aborted) return;
                    if (found.kind === 'video') { joinedVideo.current = found.id; openJoinedVideo(); return; }
                    // The job record alone would say that everything was refunded, so nothing of a refund is said.
                    if (found.kind === 'unknown') { setJoinUnsure(true); return; }
                }
                if (job) {
                    setModelId(job.model_id);
                    setSong(job.music_song?.id ?? null);
                    setRetired(job.model_name && job.output_kind ? { name: job.model_name, kind: job.output_kind } : undefined);
                    if (final === 'failed' && job.error_code !== 'user_cancelled') setFailedJob(job);
                    if (job.error_code === 'user_cancelled' && job.refunded === true) {
                        setCancelledCredits(job.credits);
                        setCancelNote(null);
                    }
                }
                if (final !== 'succeeded') return;
                let a;
                try {
                    a = await assetRequest!;
                } catch (err) {
                    if (controller.signal.aborted) return;
                    if (err instanceof ApiError && err.code === 'held') {
                        setHeld(true); setLookup('held'); return;
                    }
                    if (err instanceof ApiError && err.status === 404 && err.code === 'not_found') {
                        setLookup('missing'); return;
                    }
                    throw err;
                }
                if (controller.signal.aborted) return;
                setAsset({ url: a.url, mime: a.mime_type });
                setLookup('file');
                setExpiresAt(a.asset_expires_at ?? null);
                setStems(a.output_stems ?? []);
                await settleFirstMilestones(api, undefined, celebrationAccount);
                if (controller.signal.aborted) return;
                const celebration = celebrateOutput(id, a.mime_type, waited, celebrationAccount, {
                    url: a.url,
                    credits: Number.isFinite(job?.credits) ? job!.credits : null,
                    modelId: job?.model_id,
                });
                // Keep the original rating eligibility, and wait for the celebration to finish.
                const asked = await loadReviewAsk();
                if (controller.signal.aborted || ratingController.signal.aborted || !shouldAskForReview(asked, { waited, hasOutput: true })) return;
                setReview(celebration);
            })
            .catch(() => { if (!controller.signal.aborted) { setError(true); setLookup('failed'); } });
        return () => { unsubscribe(); controller.abort(); ratingController.abort(); };
    }, [api, id, attempt, openJoinedVideo]);

    // Succeeded, but the file is still being fetched or no longer exists: never show a bare "Done".
    const hasFinishedWithoutFile = state === 'succeeded' && !asset && !held && !error && (lookup === 'pending' || lookup === 'missing');
    const waiting = !pollEnded && !held && !asset && !error && (state === 'queued' || state === 'running');

    // A file link lasts 15 minutes and this page can stay open for longer, so each use asks for its own.
    // Null when another account has signed in meanwhile.
    async function freshFile() {
        const owner = getCacheUser();
        const file = await mediaApi(api).getAsset(id);
        return owner === getCacheUser() ? file : null;
    }

    async function run(kind: 'save' | 'share') {
        if (!asset || acting) return;
        setActing(kind);
        setNote(null);
        try {
            const file = await freshFile();
            if (!file) return;
            if (kind === 'share') {
                await shareOutput(file.url, id, file.mime_type);
            } else {
                const saved = await saveOutput(file.url, id, file.mime_type);
                setNote(saved ? t('job.savedPhotos') : t('job.allowPhotos'));
            }
        } catch {
            setNote(kind === 'save' ? t('job.saveFailed') : t('job.shareFailed'));
        } finally {
            setActing(null);
        }
    }

    async function doDelete() {
        setDeleting(true);
        setNote(null);
        const user = getCacheUser();
        try {
            await deleteCreation(api, id);
            await markCreationDeleted(id, user);
            router.replace('/library');
        } catch (err) {
            // Already gone is the same end state; any other refusal changed nothing and says why.
            if (isAlreadyGone(err)) { await markCreationDeleted(id, user); router.replace('/library'); }
            else setNote(deleteMessage(err));
        } finally {
            setDeleting(false);
        }
    }

    // Both ways in check the edits first. A completed hold deletes straight away only when no edit uses the creation.
    const askingDelete = useRef(false);
    // Counts departures (blur, unmount, another creation), so a check that finishes late can tell.
    const departures = useRef(0);
    useRatingFocusEffect(useCallback(() => () => { departures.current++; }, []));
    useEffect(() => () => { departures.current++; }, [id]);
    async function confirmDelete(held = false) {
        if (deleting || askingDelete.current) return;
        askingDelete.current = true;
        const user = getCacheUser(), left = departures.current;
        const count = await editsUsing(api, id);
        askingDelete.current = false;
        if (getCacheUser() !== user || departures.current !== left) return;
        if (held && count === 0) return doDelete();
        Alert.alert(CONFIRM_TITLE, deleteConfirmMessage(count), [
            { text: t('cinema.creatorWorkspace.cancel'), style: 'cancel' },
            { text: t('job.delete'), style: 'destructive', onPress: doDelete },
        ]);
    }

    async function doCancel() {
        if (cancelBusy.current) return;
        cancelBusy.current = true;
        ++statusVersion.current;
        setCancelling(true);
        setCancelNote(null);
        try {
            await cancelJob(api, id);
            setCancelNote(t('jobCancel.done'));
            setCancelStatus(null);
            setAttempt((n) => n + 1);
        } catch (err) {
            const key = cancelErrorKey(err);
            setCancelNote(t(key));
            if (['jobCancel.started', 'jobCancel.finished', 'jobCancel.unavailable', 'jobCancel.unsure'].includes(key)) {
                setCancelStatus(null);
            }
            if (key === 'jobCancel.unsure') setAttempt((n) => n + 1);
        } finally {
            cancelBusy.current = false;
            setCancelling(false);
        }
    }

    function confirmCancel() {
        if (cancelBusy.current || !cancelStatus?.cancellable) return;
        Alert.alert(t('jobCancel.confirmTitle'), cancelStatus.credits > 0
            ? plural('jobCancel.confirmPaid', cancelStatus.credits) : t('jobCancel.confirmFree'), [
            { text: t('jobCancel.keep'), style: 'cancel' },
            { text: t('jobCancel.confirmAction'), style: 'destructive', onPress: doCancel },
        ]);
    }

    // Only the asset endpoint can establish whether a completed job still has a file.
    const retention: Retention = lookup === 'file' || lookup === 'missing' ? retentionOf({
        job_id: id, state, model_id: modelId ?? '', credits: 0, created_at: '',
        has_asset: lookup === 'file', asset_expires_at: expiresAt,
    }, Math.max(now, Date.now())) : { kind: 'none' };
    const retentionText = retention.kind === 'unavailable' ? t('library.fileUnavailable')
        : retention.kind === 'default' ? t('library.keptDefault')
        : retention.kind === 'expires' || retention.kind === 'ended'
            ? t(retention.kind === 'ended' ? 'library.retentionEnded' : 'library.expires', {
                date: retention.date.toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
            }) : null;
    const urgent = retention.kind === 'ended' || (retention.kind === 'expires' && retention.urgent);

    const retentionFooter = retentionText && !hasFinishedWithoutFile ? <Text variant="caption" tone={urgent ? 'danger' : 'tertiary'}>{retentionText}</Text> : null;
    const canSave = !!asset && (asset.mime.startsWith('image/') || asset.mime.startsWith('video/'));

    async function reopen(replace: boolean, targetModelId?: string) {
        if (!modelId) return;
        const current = beginHandoff();
        try {
            const href = targetModelId ? await submittedHref(api, id, modelId, current, targetModelId) : await submittedHref(api, id, modelId, current, undefined, retired);
            if (href && current()) { if (replace) router.replace(href); else router.push(href); }
        } catch { if (current()) setNote(t('common.error')); }
    }
    const inlineOutput = !!asset && stems.length === 0 && !held && !error && !asset.mime.startsWith('image/');
    const next = asset ? nextStepsFor(asset.mime, modelId) : { edit: false, publish: false, makeAnother: false, reuse: false };
    const reusableKind = asset ? kindForMime(asset.mime) : null;

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('job.title') }} />
            {held ? <View style={styles.center}><Text variant="title2" accessibilityRole="header">{t('library.status.held')}</Text><Text>{t('libraryCreate.heldBody')}</Text><Button label={t('label.Library')} onPress={() => router.replace('/library')} /></View> : error ? (
                <View style={styles.center}>
                    <Text variant="body" tone="danger" style={styles.error}>{t('job.checkError')}</Text>
                    <Button variant="secondary" accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} label={t('job.checkAgain')} />
                </View>
            ) : asset && stems.length > 0 ? (
                <ScrollView style={styles.grow} contentContainerStyle={styles.actionsBody}>
                    <GeneratedChip /><StemList onReady={outputReady} api={api} jobId={id} stems={stems} />
                    {/* Inside the scroll content so the player sits above it, never under it. */}
                    {retentionFooter}
                </ScrollView>
            ) : asset ? (inlineOutput ? null : (
                <View style={styles.output} testID="job-output">
                    <Image onLoad={outputReady} source={{ uri: asset.url }} style={styles.image} contentFit="contain" transition={reduced ? 0 : { duration: ds.motion.enter, effect: 'cross-dissolve', timing: 'ease-out' }} cachePolicy="memory" accessibilityLabel={t('job.title')} accessibilityIgnoresInvertColors />
                    <GeneratedChip />
                </View>
            )) : (
                <View style={styles.center}>
                    {cancelledCredits !== null || lookup === 'missing' || state === 'failed' ? (
                        <VeyCharacter width={96} interactive mood={cancelledCredits !== null || lookup === 'missing' ? 'idle' : 'worried'} />
                    ) : null}
                    <Text accessibilityLiveRegion="polite" variant="body" tone="danger" style={state === 'failed' ? styles.error : styles.status}>{cancelledCredits !== null
                        ? cancelledCredits > 0 ? plural('jobCancel.cancelled', cancelledCredits) : t('jobCancel.cancelledFree')
                        : hasFinishedWithoutFile ? t(lookup === 'missing' ? 'library.fileUnavailable' : 'common.loading')
                        : joinUnsure ? t('musicVideo.joinUnsure')
                        : pollEnded ? t('job.stillWorking') : state === 'failed' && failedJob
                            ? failedJobMessage(failedJob.error_code, failedJob.refunded, failedJobFallback(failedJob))
                                // Until the job record is read (and a music video ruled out) nothing is known of a refund.
                                : t(state === 'failed' ? 'library.status.failed' : LABEL[state])}</Text>
                    {cancelNote ? <Text variant="body" tone="secondary" style={styles.note} accessibilityLiveRegion="polite">{cancelNote}</Text> : null}
                    {state === 'succeeded' && lookup === 'missing' ? <Button variant="secondary" accessibilityRole="button" onPress={() => router.replace('/library')} label={t('label.Library')} /> : null}
                    {(waiting || (pollEnded && !held)) && state === 'queued' && cancelStatus?.cancellable ? (
                        <Button variant="secondary" accessibilityRole="button" accessibilityLabel={t(cancelling ? 'jobCancel.cancelling' : 'jobCancel.confirm')} accessibilityState={{ busy: cancelling, disabled: cancelling }} disabled={cancelling} onPress={confirmCancel} label={t(cancelling ? 'jobCancel.cancelling' : 'jobCancel.confirm')} />
                    ) : null}
                    {joinUnsure ? <>
                        <Button variant="secondary" label={t('job.checkAgain')} onPress={() => setAttempt((n) => n + 1)} />
                        <Button variant="secondary" label={t('app.music.video.back')} onPress={() => router.push('/music/videos' as never)} />
                    </> : null}
                    {waiting ? (
                        <View testID="waiting-frame" style={styles.waitingFrame}><Shimmer /><GenerationProgress key={id} jobId={id} modelId={modelId} /></View>
                    ) : null}
                    {waiting ? (
                        <>
                            <Button variant="secondary" accessibilityRole="button" onPress={() => router.replace('/library')} label={t('job.stopWaiting')} />
                            <Text variant="body" tone="tertiary" style={styles.hint}>{t('job.keepsRunning')}</Text>
                        </>
                    ) : null}
                    {state === 'failed' && modelId ? (
                        failedJob?.error_code === 'reference_rejected_likeness' && modelId === SEEDANCE_REFERENCE_MODEL_ID ? (
                            <Button variant="primary" accessibilityRole="button" onPress={() => void reopen(true, FRAME_MODEL_ID)} label={t('app.create.referenceLikenessSwitch')} />
                        ) : null
                    ) : null}
                    {state === 'failed' && modelId ? (
                        <Button variant="secondary" accessibilityRole="button" onPress={() => void reopen(true)} label={t('recovery.retry')} />
                    ) : null}
                </View>
            )}
            {(stems.length > 0 && asset) || inlineOutput ? null : retentionFooter}
            {asset && stems.length === 0 ? (
                <ScrollView style={inlineOutput ? styles.grow : styles.actions} contentContainerStyle={styles.actionsBody}>
                    {/* A video or audio player lives in the scroll content with what follows it, so
                        nothing can be laid out over it whatever size the player renders at. */}
                    {inlineOutput && asset ? (
                        <>
                            <View style={styles.outputInline} testID="job-output">
                                <InlineMedia onReady={outputReady} key={asset.url} url={asset.url} renew={async () => (await freshFile())?.url ?? null} autoplay={autoplayOnce.current} audio={!asset.mime.startsWith('video/')} label={asset.mime.startsWith('video/') ? t('job.playVideo') : t('job.playAudio')} />
                                <GeneratedChip />
                            </View>
                            {retentionFooter}
                        </>
                    ) : null}
                    {videoOf ? <Button variant="secondary" label={t('app.music.video.library.open')} onPress={() => router.push({ pathname: '/music/videos/[id]', params: { id: videoOf } })} /> : null}
                    {song ? <Button variant="secondary" icon="vinylRecord" label={t('library.openInSongs')} onPress={() => router.push(songHref(song))} /> : null}
                    {next.edit || next.publish || next.makeAnother || next.reuse
                        ? <Text variant="title3" tone="primary" style={styles.nextTitle} accessibilityRole="header">{t('job.next.title')}</Text> : null}
                    <ToolGrid items={[
                        ...(canSave ? [{ key: 'save', icon: 'download' as const, disabled: !!acting, onPress: () => run('save'), label: acting === 'save' ? t('social.saving') : t('job.savePhotos') }] : []),
                        { key: 'share', icon: 'export' as const, disabled: !!acting, onPress: () => run('share'), label: acting === 'share' ? t('cinema.share.preparing') : t('cinema.share.share') },
                        ...(asset.mime.startsWith('image/') ? [{ key: 'ask', icon: 'chat' as const, onPress: () => router.push(askAboutHref(id)), label: t('chatDepth.ask') }] : []),
                        ...(next.edit ? [{ key: 'edit', icon: 'penNib' as const, onPress: () => router.push(editHref(id)), label: t('job.next.edit') }] : []),
                        ...(next.publish ? [{ key: 'publish', icon: 'broadcast' as const, onPress: () => router.push(publishHref(id)), label: t('job.next.publish') }] : []),
                        ...(next.makeAnother && modelId ? [{ key: 'again', icon: 'plus' as const, onPress: () => void reopen(false), label: t('job.next.makeAnother') }] : []),
                        ...(next.reuse && reusableKind ? [{ key: 'reuse', icon: 'swap' as const, onPress: () => router.push(creativeReuseHref(id, reusableKind)), label: t('job.next.reuse') }] : []),
                    ]} />
                    {note ? <Text variant="body" tone="secondary" style={styles.note} accessibilityLiveRegion="polite">{note}</Text> : null}
                    <FacelessSoundCard jobId={id} followup={followup} state={state} modelId={modelId} mime={asset?.mime} />
                    <JobProvenance api={api} jobId={id} />
                    <Link href={{ pathname: '/report', params: { kind: 'job', id } }} asChild>
                        <Button variant="tertiary" accessibilityRole="button" icon="flag" label={t('job.report')} />
                    </Link>
                    {song ? null : <HoldToConfirmButton icon="trash" disabled={deleting} label={deleting ? t('job.deleting') : t('job.holdToDelete')} hint={t('job.holdToDeleteHint')}
                        onConfirm={() => void confirmDelete(true)} onTap={() => setNote(t('job.holdToDeleteTap'))} onAccessibilityActivate={() => void confirmDelete()} />}
                </ScrollView>
            ) : null}
        </View>
    );
}

const sheets = themedStyles((p) => ({
    accentInk: { color: p.accent },

    screen: { flex: 1, backgroundColor: p.bg, paddingHorizontal: ds.space.gutter, paddingVertical: ds.space.lg, justifyContent: 'center' },
    center: { alignItems: 'center', gap: ds.space.md },
    // Where the picture will be. The job does not say its shape, so the frame promises none.
    waitingFrame: { width: '100%', minHeight: 240, justifyContent: 'center', overflow: 'hidden', padding: ds.space.lg, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    status: { color: p.textSecondary, },
    hint: { color: p.textTertiary, textAlign: 'center' },
    error: { color: p.danger, textAlign: 'center' },
    output: { flex: 1, justifyContent: 'center', overflow: 'hidden' },
    // Video and audio sit inside the scroll content, so the box is content-sized and in normal flow.
    outputInline: { gap: ds.space.sm },
    image: { flex: 1, width: '100%' },
    actions: { flexGrow: 0, flexShrink: 1 },
    nextTitle: { color: p.textPrimary, },
    actionsBody: { gap: ds.space.sm, paddingTop: ds.space.md },
    grow: { flex: 1 },
    note: { color: p.textSecondary, textAlign: 'center' },
}));
