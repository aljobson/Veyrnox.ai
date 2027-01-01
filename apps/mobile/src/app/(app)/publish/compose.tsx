import { deletePrivatePost, privatePosts, restorePrivateMedia, savePrivatePost, type PrivatePostDraft } from '../../../lib/privatePostDrafts';
import { publishPick, resolvePublishPick } from '../../../lib/publishHandoff';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { Text as StatusText } from '../../../components/ui/Text';
import { Button, Text as ThemedText } from '../../../components/ui';
import { MediaLibraryGrid } from '../../../components/publish/MediaLibraryGrid';
import { ChosenMediaPreview } from '../../../components/publish/ChosenMediaPreview';
import { NetworkPreviews } from '../../../components/publish/NetworkPreviews';
import { usePublishRole } from '../../../lib/usePublishRole';
import { canPublish } from '../../../lib/publishDashboard';
import { composeGates, toggleAccount } from '../../../lib/publishComposeGates';
import { AccountChoices } from '../../../components/publish/AccountChoices';
import { ComposePresets } from '../../../components/publish/ComposePresets';
import { brandStore } from '../../../lib/publishBrand';
import { presetScopeToken } from '../../../lib/publishPresets';
import { PublishMediaSelection } from '../../../components/PublishMediaSelection';
import { PlanLocked } from '../../../components/publish/PlanLocked';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardScreen } from '../../../components/KeyboardScreen';
import { KeyboardFormScrollView } from '../../../components/KeyboardFormScrollView';
import { fetchCatalog, mediaApi } from '../../../lib/media';
import { fetchAccounts, publishErrorMessage, type PublishAccount } from '../../../lib/publish';
import { MAX_TEXT, accountReason, blockerText, mediaBlocker, captionWarning, cleanNetworkText, composeErrorMessage, createBody, createPost, validateDraft, type Draft, type When, type YoutubeVisibility } from '../../../lib/publishCompose';
import { confirmSlot, fetchQueues, queueErrorKey, reserveSlot, type PublishQueue } from '../../../lib/publishQueues';
import { NetworkTextFields, QueuePicker, YoutubeVisibilityChips } from '../../../components/ComposeExtras';
import { formatLocale, t } from '../../../lib/i18n';
import { WhenPicker, whenFrom } from '../../../components/WhenPicker';
import { appStorage, getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { createDraftKeys, draftSignature, isDefiniteRefusal } from '../../../lib/draftKey';
import { PublishUploadPanel } from '../../../components/PublishUploadPanel';
import { choiceId, choiceMedia, toggleChoice, type CreationPick, type MediaChoice, type UploadPick } from '../../../lib/publishMediaChoice';
import { useStepBack } from '../../../lib/useStepBack';
import { colors, noticeColor } from '../../../theme';
import { usePublishApi } from '../../../lib/usePublishApi';

const draftKeys = createDraftKeys(appStorage);
const captionsKey = (text: string, networkText: Record<string, string>) =>
    JSON.stringify([text.trim(), Object.entries(networkText).filter(([, value]) => value.trim()).sort()]);
const NO_CAPTIONS = captionsKey('', {});

export default function Compose() {
    const api = usePublishApi();
    const router = useRouter();
    const role = usePublishRole(api);
    const { jobId: presetJob } = useLocalSearchParams<{ jobId?: string | string[] }>();
    const presetJobId = Array.isArray(presetJob) ? presetJob[0] : presetJob;
    const [picks, setPicks] = useState<CreationPick[] | null>(null);
    const [accounts, setAccounts] = useState<PublishAccount[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [choices, setChoices] = useState<MediaChoice[]>([]);
    const chosen = choices[0] || null;
    const [carouselEnabled, setCarouselEnabled] = useState(false);
    // Two screens on one route: pick the content, then say how to post it. The library stays mounted behind the second one,
    // so an upload and the loaded pictures survive going back.
    const [step, setStep] = useState<'content' | 'post'>('content');
    // "Publish this" opens the second screen directly, so its Back leaves the page.
    const [handedOff, setHandedOff] = useState(false);
    const [busy, setBusy] = useState(false);
    const posting = step === 'post' && chosen !== null;
    function showContent() {
        // Stay while a post is sending: its progress and any error show on this screen.
        if (busy) return;
        // The caption field goes away with this screen, so a draft save waiting for it to finish editing runs now.
        const pending = afterEditing.current;
        afterEditing.current = null;
        pending?.();
        setStep('content'); setHandedOff(false);
    }
    const [accountIds, setAccountIds] = useState<string[]>([]);

    const [gates, setGates] = useState<ReturnType<typeof composeGates> | null>(null);
    const [freePlan, setFreePlan] = useState(false);
    const presetScope = useRef<string | null>(null);
    const prefillAllowed = useRef(true);
    const [scopeVersion, setScopeVersion] = useState(0);
    const scopeGeneration = useRef(0), currentApi = useRef(api);
    currentApi.current = api;
    const [scopeNote, setScopeNote] = useState(false);
    const [text, renderText] = useState('');
    const [mode, setMode] = useState<'now' | 'schedule' | 'queue'>('schedule');
    const [networkText, renderNetworkText] = useState<Record<string, string>>({});
    // On a quick save the native input can still be ahead of JS. Finish editing and
    // use the native final text before writing or telling the user the draft is saved.
    const captionInput = useRef<ComponentRef<typeof TextInput>>(null);
    const afterEditing = useRef<(() => void) | null>(null);
    const captions = useRef({ text: '', networkText: {} as Record<string, string> });
    function setText(value: string) {
        captions.current.text = value;
        renderText(value);
    }
    function setNetworkText(value: Record<string, string>) {
        captions.current.networkText = value;
        renderNetworkText(value);
    }
    // The captions as last saved to, or opened from, a private draft. Anything else is work that leaving would lose.
    const [savedCaptions, setSavedCaptions] = useState(NO_CAPTIONS);
    const leave = useStepBack(posting && (!handedOff || busy), showContent,
        { on: !busy && captionsKey(text, networkText) !== savedCaptions, ask: askToLeave });
    const [ytVisibility, setYtVisibility] = useState<YoutubeVisibility>('private');
    const [queues, setQueues] = useState<PublishQueue[]>([]);
    const [queueId, setQueueId] = useState<string | null>(null);
    const [date, setDate] = useState('');
    const [time, setTime] = useState('');
    const [uploadsEnabled, setUploadsEnabled] = useState(false);
    const [preparing, setPreparing] = useState(false);
    const preparingRef = useRef(false);
    const [problem, setProblem] = useState<string | null>(null);
    useAnnouncement(problem);
    useAnnouncement(posting ? t('publishParity.media.chosen') : null, { everywhere: true });
    const nothingChosen = chosen === null;
    useEffect(() => { if (nothingChosen) { setStep('content'); setHandedOff(false); } }, [nothingChosen]);
    const [drafts, setDrafts] = useState<PrivatePostDraft[]>([]);
    const [editing, setEditing] = useState<string | null>(null);
    const [loadDraftError, setLoadDraftError] = useState(false);
    const [draftBusy, setDraftBusy] = useState(false);
    const working = useRef(false);
    const scope = presetScopeToken();
    const generation = scopeGeneration.current;
    const current = () => scope === presetScopeToken() && generation === scopeGeneration.current && api === currentApi.current;
    const draftDisabled = draftBusy || preparing || busy;

    useEffect(() => {
        let active = true;
        privatePosts(scope).then(items => {
            if (active && scope === presetScopeToken()) {
                setDrafts(items); setLoadDraftError(false);
            }
        }).catch(() => {
            if (active && scope === presetScopeToken()) setLoadDraftError(true);
        });
        return () => { active = false; };
    }, [scope, scopeVersion]);

    function applyDraft(item: PrivatePostDraft | null, media: MediaChoice[]) {
        setEditing(item?.id ?? null); setChoices(media); setText(item?.text ?? '');
        setNetworkText(gates?.variants && item ? item.networkText : {});
        setSavedCaptions(captionsKey(captions.current.text, captions.current.networkText));
        setAccountIds([]); setQueueId(null); setDate(''); setTime('');
        setMode(gates?.schedule ? 'schedule' : 'now'); setYtVisibility('private');
        presetScope.current = null; setScopeNote(false); setProblem(null);
    }

    async function draftAction(action: () => Promise<void>) {
        if (busy || preparingRef.current || working.current || !current()) return;
        working.current = true; setDraftBusy(true);
        try { await action(); }
        catch { if (current()) Alert.alert(t('compose.draftError')); }
        finally {
            if (generation === scopeGeneration.current) { working.current = false; setDraftBusy(false); }
        }
    }

    function saveDraft(onSaved: () => void = () => Alert.alert(t('compose.saved'), t('compose.draftHint'))) {
        const input = captionInput.current;
        if (input?.isFocused()) {
            afterEditing.current = () => persistDraft(onSaved);
            input.blur();
            return;
        }
        if (!afterEditing.current) persistDraft(onSaved);
    }

    function persistDraft(onSaved: () => void) {
        void draftAction(async () => {
            const item = await savePrivatePost(scope, editing, choices, captions.current.text, captions.current.networkText);
            if (!current()) return;
            setEditing(item.id);
            setDrafts(old => [item, ...old.filter(row => row.id !== item.id)]);
            setSavedCaptions(captionsKey(item.text, item.networkText));
            onSaved();
        });
    }

    function askToLeave(go: () => void) {
        Alert.alert(t('compose.leaveTitle'), t('compose.unsaved'), [
            { text: t('projectDocument.keepEditing'), style: 'cancel' },
            { text: t('editor.discard'), style: 'destructive', onPress: go },
            // A draft needs its media: without any, or while a file is still uploading, there is nothing to save it with.
            ...(choices.length && !preparingRef.current ? [{ text: t(editing ? 'compose.update' : 'compose.save'), onPress: () => saveDraft(go) }] : []),
        ]);
    }

    function openDraft(item: PrivatePostDraft) {
        const open = () => void draftAction(async () => {
            const media = await restorePrivateMedia(api, item, uploadsEnabled, current);
            if (!current()) return;
            if (media) { applyDraft(item, media); setStep('post'); setHandedOff(false); }
            else Alert.alert(t('compose.missingMedia'));
        });
        if (!choices.length && !text && !Object.values(networkText).some(Boolean)) return open();
        Alert.alert(t('compose.replace'), t('compose.unsaved'), [
            { text: t('publish.cancel'), style: 'cancel' },
            { text: t('compose.open'), onPress: open },
        ]);
    }

    function deleteDraft(item: PrivatePostDraft) {
        Alert.alert(t('compose.deleteTitle'), t('compose.keepMedia'), [
            { text: t('publish.cancel'), style: 'cancel' },
            { text: t('compose.delete'), style: 'destructive', onPress: () => void draftAction(async () => {
                await deletePrivatePost(item);
                if (!current()) return;
                setDrafts(old => old.filter(row => row.id !== item.id));
                // The caption on screen is now the only copy.
                if (editing === item.id) { setEditing(null); setSavedCaptions(NO_CAPTIONS); }
            }) },
        ]);
    }

    useEffect(() => {
        const reset = () => {
            scopeGeneration.current++; prefillAllowed.current = false;
            afterEditing.current = null; working.current = false; setDraftBusy(false); setDrafts([]); setEditing(null);
            setLoadDraftError(false); setText(''); setNetworkText({}); setSavedCaptions(NO_CAPTIONS); setDate(''); setTime(''); setYtVisibility('private');
            setAccountIds([]); setChoices([]); setQueueId(null); setAccounts(null); setQueues([]); setGates(null); setFreePlan(false); setMode('schedule'); setPicks(null); setError(null); setProblem(null);
            if (presetScope.current) { presetScope.current = null; setScopeNote(true); }
            setScopeVersion(v => v + 1);
        };
        const userOff = subscribeCacheUser(reset), brandOff = brandStore.subscribe(reset);
        return () => { scopeGeneration.current++; userOff(); brandOff(); };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const scope = presetScopeToken(), version = scopeGeneration.current;
        const valid = () => !cancelled && scope === presetScopeToken() && version === scopeGeneration.current && api === currentApi.current;
        setAccounts(null); setError(null);
        Promise.all([mediaApi(api).listJobs(), fetchCatalog(), fetchAccounts(api)])
            .then(async ([page, catalog, acc]) => {
                if (!valid()) return;
                const nextGates = composeGates(acc);
                const list = page.jobs.map(job => publishPick(job, catalog)).filter((pick): pick is CreationPick => pick !== null);
                // Resolve a "Publish this" handoff before clearing loading so the creation is already selected on first paint.
                let preselected: CreationPick | null = null;
                let preselectProblem: string | null = null;
                if (presetJobId && prefillAllowed.current) {
                    const result = await resolvePublishPick(api, presetJobId, page.jobs, catalog, valid);
                    if (!valid()) return;
                    prefillAllowed.current = false;
                    if (result?.pick) preselected = result.pick;
                    else if (result?.error) preselectProblem = t(result.error);
                }
                setGates(nextGates); setFreePlan(acc.plansEnabled && acc.planTier === 'free');
                if (!nextGates.schedule) setMode('now');
                setPicks(list.slice(0, 24));
                setAccounts(acc.accounts);
                setUploadsEnabled(acc.uploadsEnabled);
                setCarouselEnabled(acc.carouselEnabled === true);
                if (preselected) { setChoices([preselected]); setStep('post'); setHandedOff(true); }
                else if (preselectProblem) setProblem(preselectProblem);
                if (nextGates.queues) { const queueList = await fetchQueues(api).catch(() => [] as PublishQueue[]); if (valid()) setQueues(queueList.filter(q => q.enabled)); }
            })
            .catch((err) => valid() && setError(publishErrorMessage(err)));
        return () => {
            cancelled = true;
        };
    }, [api, presetJobId, scopeVersion]);

    const eligible = (accounts || []).filter(a => a.status === 'active' && a.publishingEnabled && a.supportedMedia.length > 0);
    const items = choiceMedia(choices);
    const available = eligible.filter(a => accountReason(a, items) === null);
    const queue = gates?.queues && mode === 'queue' ? queues.find((q) => q.id === queueId) ?? null : null;
    const queueAccounts = queue && accounts ? accounts.filter((a) => queue.accountIds.includes(a.id)) : [];
    const queueUsable = !!queue && queueAccounts.length === queue.accountIds.length && queueAccounts.every((a) => eligible.some((e) => e.id === a.id));
    const selected = queue ? queueAccounts : eligible.filter((a) => accountIds.includes(a.id));
    const chosenAccounts = selected;
    const maxMedia = carouselEnabled ? Math.min(10, ...chosenAccounts.map(a => a.carousel?.max || 1)) : 1;
    const blockedNetwork = mediaBlocker(items, chosenAccounts);
    const blocker = choices.length > 1 && !carouselEnabled ? t('app.publish.carousel.closed') : blockedNetwork ? blockerText(items, blockedNetwork) : null;
    const when: When | null = !gates?.schedule || mode !== 'schedule' ? { kind: 'now' } : (() => { const d = whenFrom(date, time); return d ? { kind: 'at', at: d } : null; })();
    const networks = [...new Set(selected.map((a) => a.network))];
    const warn = captionWarning(text, networks);
    const showYoutube = networks.includes('youtube');

    function toggle(id: string) {
        setAccountIds(ids => toggleAccount(ids, id, gates?.multiAccount === true));
    }

    function pickCreation(pick: CreationPick) {
        if (preparingRef.current) return;
        const already = choices.some(item => choiceId(item) === choiceId(pick));
        if (carouselEnabled || !already) {
            setChoices(old => toggleChoice(old, pick, maxMedia));
            if (maxMedia === 1) setAccountIds([]);
        }
        if (!carouselEnabled) setStep('post');
    }

    function pickUploads(uploads: UploadPick[]) {
        const before = choices.flatMap(item => item.kind === 'upload' ? [item.uploadId] : []);
        setChoices(old => {
            if (maxMedia === 1 && uploads.length) return uploads.map(item => ({ kind: 'upload', ...item }));
            const removed = new Set(before.filter(id => !uploads.some(upload => upload.uploadId === id)));
            const kept = old.filter(item => item.kind === 'job' || !removed.has(item.uploadId));
            return [...kept, ...uploads.filter(upload => !kept.some(item => item.kind === 'upload' && item.uploadId === upload.uploadId)).map(item => ({ kind: 'upload' as const, ...item }))];
        });
        if (maxMedia === 1 && uploads.length) setAccountIds([]);
        // Removing another upload also reports the current one: only a new file moves on.
        if (!carouselEnabled && uploads.some(upload => !before.includes(upload.uploadId))) setStep('post');
    }

    function submit() {
        if (working.current || role === null || !canPublish(role) || !chosen || !accounts || busy || preparingRef.current) return;
        const capturedScope = presetScopeToken(), capturedVersion = scopeGeneration.current;
        const stillCurrent = () => capturedScope === presetScopeToken() && capturedVersion === scopeGeneration.current && api === currentApi.current;
        if (blocker) { setProblem(blocker); return; }
        if (!when) {
            setProblem(t('publish.enterthedateasYYYYMMDD'));
            return;
        }
        if (mode === 'queue' && (!queue || !queueUsable)) {
            setProblem(queue ? t('compose.queueNoMatch') : t('compose.queuePick'));
            return;
        }
        const draft: Draft = { jobId: chosen.kind === 'job' ? chosen.job.job_id : '', ...(chosen.kind === 'upload' ? { uploadId: chosen.uploadId } : {}), mediaType: chosen.mediaType, media: choiceMedia(choices), accountIds: selected.map((a) => a.id), text, when, networkText: gates?.variants ? cleanNetworkText(networkText, networks) : {}, ...(showYoutube && gates?.youtubeVisibility ? { youtubeVisibility: ytVisibility } : {}), ...(queue ? { queue: { id: queue.id, name: queue.name } } : {}) };
        const now = new Date();
        const invalid = validateDraft(draft, accounts ?? [], now);
        if (invalid) {
            setProblem(invalid);
            return;
        }
        setProblem(null);
        const where = selected.map((a) => `${a.displayName} (${a.network})`).join(', ');
        if (queue) {
            Alert.alert(t('compose.queueTitle'), t('compose.queueConfirm', { queue: queue.name, where }), [
                { text: t('publish.cancel'), style: 'cancel' },
                { text: t('compose.queueAction'), onPress: () => { if (!preparingRef.current && stillCurrent()) void send(draft, now, stillCurrent); } },
            ]);
            return;
        }
        // YouTube can be unlisted or private, so the confirmation may not call the post public.
        const hidden = showYoutube && draft.youtubeVisibility !== undefined && draft.youtubeVisibility !== 'public' ? `\n\nYouTube: ${t(`publishParity.youtube.${draft.youtubeVisibility}`)}` : '';
        const summary = when.kind === 'now' ? t(hidden ? 'publish.thispostsnow' : 'publish.thispoststonowandispublic', { value1: where }) : t('publish.thisschedulesaposttoforYou', { value1: where, value2: when.at.toLocaleString(formatLocale(undefined), { dateStyle: 'medium', timeStyle: 'short' }) });
        Alert.alert(when.kind === 'now' ? t('publish.postnow') : t('publish.schedulethispost'), `${summary}${hidden}`, [
            { text: t('publish.cancel2'), style: 'cancel' },
            { text: when.kind === 'now' ? t('publish.postnow2') : t('publish.schedule'), onPress: () => { if (!preparingRef.current && stillCurrent()) void send(draft, now, stillCurrent); } },
        ]);
    }

    async function send(draft: Draft, now: Date, stillCurrent: () => boolean) {
        // The key is saved before the send and kept until the server answers, so a retry after a dropped connection,
        // or after the app was closed in the middle, is the same post and cannot be published twice (ADR-0122).
        if (preparingRef.current || !stillCurrent()) return;
        const user = getCacheUser();
        const key = await draftKeys.keyFor(user, draftSignature(draft));
        if (preparingRef.current || !stillCurrent()) return;
        setBusy(true);
        let stage: 'reserve' | 'post' | 'confirm' = 'post';
        try {
            if (draft.queue) {
                stage = 'reserve';
                // Reserve the slot, post at its time, then confirm it. A retry repeats all three safely with the same key.
                const slot = await reserveSlot(api, draft.queue.id, key);
                if (!stillCurrent()) return;
                const reserved = slot.accountIds.map(id => accounts?.find(account => account.id === id));
                if (reserved.some(account => !account)) { setProblem(t('compose.queueNoMatch')); return; }
                const blocked = mediaBlocker(draft.media || [], reserved as PublishAccount[]);
                if (blocked) { setProblem(blockerText(draft.media || [], blocked)); return; }
                stage = 'post';
                const made = await createPost(api, createBody({ ...draft, accountIds: slot.accountIds, when: { kind: 'at', at: slot.scheduledAt } }, key, now));
                if (!stillCurrent()) return;
                stage = 'confirm';
                await confirmSlot(api, slot.assignmentId, made.postId);
            } else {
                await createPost(api, createBody(draft, key, now));
            }
            if (!stillCurrent()) return;
            await draftKeys.drop(user);
            if (!stillCurrent()) return;
            leave(() => router.replace({ pathname: '/publish/posts', params: { done: draft.queue ? 'queued' : draft.when.kind === 'at' ? 'scheduled' : 'posted' } }));
        } catch (err) {
            if (!stillCurrent()) return;
            if (stage !== 'confirm' && isDefiniteRefusal(err)) await draftKeys.drop(user);
            setProblem(stage === 'post' ? composeErrorMessage(err, !!draft.uploadId) : t(queueErrorKey(err)));
        } finally {
            setBusy(false);
        }
    }

    if (role !== null && !canPublish(role)) return <View style={styles.screen}><Stack.Screen options={{ title: t('publish.newpost') }} /><ThemedText>{t('publishParity.compose.readOnly')}</ThemedText></View>;
    if (error) return <View style={styles.screen}><Stack.Screen options={{ title: t('publish.newpost') }} /><Text style={styles.error}>{error}</Text></View>;
    if (role === null || !gates || !picks || !accounts) return <View style={styles.screen}><Stack.Screen options={{ title: t('publish.newpost') }} /><ActivityIndicator color={colors.accent} /></View>;

    return (
        <KeyboardScreen style={styles.screen}>
            <Stack.Screen options={{ title: t('publish.newpost') }} />
            {draftBusy ? <ActivityIndicator color={colors.accent} /> : null}
            <View testID="compose-pick" style={posting ? styles.away : styles.page}>
                <KeyboardFormScrollView pointerEvents={draftBusy ? 'none' : 'auto'} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                    {loadDraftError ? <StatusText variant="inherit" accessibilityRole="alert" style={styles.error}>{t('compose.draftError')}</StatusText> : null}
                    {drafts.length ? <>
                        <Text style={styles.heading} accessibilityRole="header">{t('compose.localDrafts')}</Text>
                        {drafts.map(item => <View key={item.id} style={[styles.row, editing === item.id && styles.rowOn]}>
                            <Text style={styles.rowText} numberOfLines={2}>{item.text.trim() || t('compose.untitled')}</Text>
                            <Text style={styles.muted}>{new Date(item.modified).toLocaleString(formatLocale(undefined))}</Text>
                            <View style={styles.chips}>
                                <Button variant="secondary" disabled={draftDisabled} label={t('compose.open')} onPress={() => openDraft(item)} />
                                <Button variant="secondary" disabled={draftDisabled} label={t('compose.delete')} onPress={() => deleteDraft(item)} />
                            </View>
                        </View>)}
                    </> : null}
                    {scopeNote ? <StatusText variant="inherit" style={styles.muted} accessibilityLiveRegion="polite">{t('publishDepth.presets.scopeCleared')}</StatusText> : null}
                    <Text style={styles.heading} accessibilityRole="header">{t('publish.1Creation')}</Text>
                    {picks.length === 0 ? <><Text style={styles.muted}>{t('publish.nofinishedimagesorvideosyetMake')}</Text><Button variant="secondary" label={t('empty.library.action')} onPress={() => router.push('/create')} /></>
                        : <Text style={styles.muted}>{carouselEnabled ? t('publishCompose.pickSeveral') : t('publishCompose.pickOne')}</Text>}
                    <MediaLibraryGrid api={api} picks={picks} choices={choices} max={maxMedia} disabled={preparing || busy} onToggle={pickCreation} />
                    <PublishUploadPanel api={api} enabled={uploadsEnabled} max={maxMedia} nonUploadCount={choices.filter(item => item.kind === 'job').length}
                        selectedUploads={choices.flatMap(item => item.kind === 'upload' ? [{ uploadId: item.uploadId, mediaType: item.mediaType }] : [])}
                        onSelect={pickUploads} onBusyChange={value => { preparingRef.current = value; setPreparing(value); }} />
                </KeyboardFormScrollView>
                {chosen ? <View style={styles.next}>
                    {carouselEnabled ? <StatusText variant="inherit" style={styles.muted} accessibilityLiveRegion="polite">{t('app.publish.carousel.limit', { count: choices.length, max: maxMedia })}</StatusText> : null}
                    <Button label={t('publishCompose.next')} disabled={preparing || draftBusy} onPress={() => setStep('post')} />
                </View> : null}
            </View>
            {posting ? <KeyboardFormScrollView pointerEvents={draftBusy ? 'none' : 'auto'} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                <ChosenMediaPreview api={api} choice={chosen} />
                {carouselEnabled || choices.length > 1 ? <PublishMediaSelection items={choices} max={maxMedia} onChange={setChoices} disabled={preparing || busy} /> : null}
                <Button variant="secondary" label={t('publishCompose.changeContent')} disabled={busy || draftBusy} onPress={showContent} />
                {blocker ? <StatusText variant="inherit" style={styles.error} accessibilityRole="alert">{blocker}</StatusText> : null}
                <Text style={styles.heading} accessibilityRole="header">{t('publish.2Accounts')}</Text>
                {available.length === 0 ? <><Text style={styles.muted}>{t('publish.noconnectedaccountcanpostayet', { value1: chosen.mediaType })}</Text><Button variant="secondary" label={t('connect.title')} onPress={() => router.push('/publish/connect')} /></> : null}
                {queue ? <Text style={styles.muted}>{queueUsable ? t('compose.queueAccounts', { names: queueAccounts.map((a) => a.displayName).join(', ') }) : t('compose.queueNoMatch')}</Text> : null}
                {queue ? null : <AccountChoices accounts={accounts} items={items} selectedIds={accountIds} onToggle={toggle} />}

                <Text style={styles.heading} accessibilityRole="header">{t('publish.3Text')}</Text>
                {gates.presets ? <ComposePresets api={api} text={text} networkText={networkText} mode={mode} selected={selected} eligible={eligible} disabled={busy || preparing || !accounts}
                    onApply={(value, scope) => {
                        if (scope !== presetScopeToken() || api !== currentApi.current) return;
                        setText(value.text); setAccountIds(gates.multiAccount ? value.accountIds : value.accountIds.slice(0, 1)); setNetworkText({}); presetScope.current = scope; setScopeNote(false);
                    }} /> : null}
                <TextInput ref={captionInput} style={styles.input} multiline value={text} onChangeText={setText}
                    onEndEditing={event => {
                        const pending = afterEditing.current;
                        afterEditing.current = null;
                        if (!current()) return;
                        setText(event.nativeEvent.text);
                        pending?.();
                    }}
                    placeholder={t('publish.writethecaption')} accessibilityLabel={t('publish.caption')} placeholderTextColor={colors.muted} maxLength={MAX_TEXT} />
                <Text style={styles.muted}>{text.length} / {MAX_TEXT}</Text>
                {warn ? <Text style={styles.warn}>{warn}</Text> : null}
                {gates.variants ? <NetworkTextFields networks={networks} values={networkText} onChange={(n, v) => setNetworkText({ ...captions.current.networkText, [n]: v })} /> : freePlan ? <PlanLocked message={t('publishCompose.differenttextforeachnetworkneedsthe')} /> : <ThemedText tone="secondary">{t('publishLinks.variantsOffNote')}</ThemedText>}
                <Button variant="secondary" label={t(editing ? 'compose.update' : 'compose.save')} disabled={draftDisabled} onPress={() => saveDraft()} />
                <Text style={styles.muted}>{t('compose.draftHint')}</Text>
                <NetworkPreviews api={api} accounts={selected} choice={chosen} text={text} networkText={networkText} variants={gates.variants} />
                {showYoutube ? gates.youtubeVisibility ? <><YoutubeVisibilityChips value={ytVisibility} onChange={setYtVisibility} /><ThemedText tone="secondary">{t(`publishParity.youtube.${ytVisibility}`)}</ThemedText><ThemedText tone="secondary">{t('publishParity.youtube.only')}</ThemedText></> : <ThemedText tone="secondary">{t('publishParity.youtube.publicDefault')}</ThemedText> : null}

                {!gates.paid ? <><ThemedText tone="secondary">{t('publishCompose.postingneedsthePublishPlan')}</ThemedText><Button variant="secondary" label={t('publishParity.plan.see')} onPress={() => router.push('/publish')} /></> : null}
                {gates.paid ? <>
                    <Text style={styles.heading} accessibilityRole="header">{t('publish.4When')}</Text>
                    <View style={styles.chips}>
                        <Pressable accessibilityRole="button" accessibilityState={{ selected: mode === 'now' }} style={[styles.chip, mode === 'now' && styles.chipOn]} onPress={() => setMode('now')}><Text style={[styles.chipText, mode === 'now' && styles.chipTextOn]}>{t('publish.postnow2')}</Text></Pressable>
                        {gates.schedule ? <Pressable accessibilityRole="button" accessibilityState={{ selected: mode === 'schedule' }} style={[styles.chip, mode === 'schedule' && styles.chipOn]} onPress={() => setMode('schedule')}><Text style={[styles.chipText, mode === 'schedule' && styles.chipTextOn]}>{t('publish.schedule')}</Text></Pressable> : null}
                        {gates.queues && queues.length > 0 ? <Pressable accessibilityRole="button" accessibilityState={{ selected: mode === 'queue' }} style={[styles.chip, mode === 'queue' && styles.chipOn]} onPress={() => setMode('queue')}><Text style={[styles.chipText, mode === 'queue' && styles.chipTextOn]}>{t('compose.queue')}</Text></Pressable> : null}
                    </View>
                </> : null}
                {gates.queues && mode === 'queue' ? <QueuePicker queues={queues} value={queueId} onChange={setQueueId} /> : null}
                {gates.schedule && mode === 'schedule' ? (
                    <WhenPicker date={date} time={time} onChange={(d, t) => { setDate(d); setTime(t); }} />
                ) : null}

                {problem ? <Text style={styles.error}>{problem}</Text> : null}
                {gates.paid ? <>
                    {selected.length === 0 ? <Text style={styles.muted}>{t('compose.pickAccount')}</Text> : null}
                    <Pressable accessibilityRole="button" disabled={busy || preparing || selected.length === 0} accessibilityState={{ disabled: busy || preparing || selected.length === 0 }} style={[styles.button, (busy || preparing || selected.length === 0) && styles.off]} onPress={submit}>
                        {busy ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.buttonText}>{mode === 'queue' ? t('compose.queueAction') : mode === 'schedule' ? t('publish.schedule') : t('publish.postnow2')}</Text>}
                    </Pressable>
                </> : null}
            </KeyboardFormScrollView> : null}
        </KeyboardScreen>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    body: { padding: 16, gap: 10 },
    page: { flex: 1 },
    away: { display: 'none' },
    next: { padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
    heading: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 10 },
    row: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 12, gap: 2 },
    rowOn: { borderColor: colors.accent },
    rowText: { color: colors.text, fontSize: 15 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
    chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { color: colors.body },
    chipTextOn: { color: colors.accentInk, fontWeight: '600' },
    input: { backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: 12, padding: 12, color: colors.text, fontSize: 16, minHeight: 48 },
    muted: { color: colors.muted, fontSize: 13 },
    warn: { color: noticeColor, fontSize: 13 },
    error: { color: colors.danger },
    button: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
    off: { opacity: 0.4 },
    buttonText: { color: colors.accentInk, fontWeight: '700', fontSize: 16 },
});
