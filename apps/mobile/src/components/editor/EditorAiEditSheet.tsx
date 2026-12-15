import { hasTitleTrack, measuredPlan } from '../../lib/editorTitleFit';
import { canMeasureTitle } from '../../lib/editorTitleMetrics';
import type { DocumentApplyResult } from '../../lib/editorDocumentGate';
import { EDITOR_AI_EDIT_ENABLED } from '../../lib/editorFlag';
import { subscribeCacheUser } from '../../lib/appCache';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ApiError, type ApiClient } from '../../lib/api';
import { touchTarget } from '../../lib/a11y';
import { t, rawText } from '../../lib/i18n';
import { checkPlan, planSummary, sameRevision, type Freshness, type PlanResult } from '../../lib/editorAgentPlan';
import { aiEditKeyFor, aiEditMessage, fetchAiEditQuote, recoverAiEdit, runAiEdit, type AiEditOutcome, type AiEditQuote } from '../../lib/editorAiEdit';
import type { PendingSend } from '../../lib/chat';
import { canvasAspectRatio, type Canvas, type Timeline } from '../../lib/nativeEditorModel';
import { useReducedMotion } from '../ui/useReducedMotion';
import { studioColors as colors, ds, text, tokensForScheme } from '../../theme';
import { Text } from '../ui/Text';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { bottomSheetSafePadding } from '../../lib/modalLayout';
import { PreparedText } from './CaptionWords';
import { EditorTextOverlay } from './EditorTextOverlay';
import { KeyboardScreen } from '../KeyboardScreen';
import { KeyboardFormScrollView } from '../KeyboardFormScrollView';

type DiagramState = 'waiting' | 'ready' | 'unavailable';

function TitlePositionDiagram({ id, tl, ratio, frame, fontReady, liveStatus, onStateChange }: {
    id: string; tl: Timeline; ratio: number; frame: number; fontReady?(family: string): boolean;
    liveStatus: boolean; onStateChange?(id: string, state: DiagramState): void;
}) {
    const [canvas, setCanvas] = useState({ width: 0, height: 0 });
    const [pending, setPending] = useState(false);
    const [unavailable, setUnavailable] = useState(false);
    const [retryKey, setRetryKey] = useState(0);
    const activeTexts = tl.tracks.filter(track => track.kind === 'text' && !track.hidden).flatMap(track =>
        tl.text.filter(item => item.trackId === track.id && item.start <= frame && frame < item.start + item.len));
    const hasCanvas = canvas.width > 0 && canvas.height > 0;
    const waiting = activeTexts.length > 0 && !unavailable && (!hasCanvas || pending);
    const state: DiagramState = unavailable ? 'unavailable' : waiting ? 'waiting' : 'ready';
    const onStateRef = useRef(onStateChange);
    onStateRef.current = onStateChange;
    useLayoutEffect(() => {
        onStateRef.current?.(id, state);
    }, [id, state]);
    return <View style={styles.diagramBlock}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            onLayout={({ nativeEvent: { layout: { width, height } } }) => setCanvas({ width, height })}
            style={{ alignSelf: 'center', width: '100%', maxWidth: 240 * ratio,
                aspectRatio: ratio, backgroundColor: tl.background, overflow: 'hidden' }}>
            <PreparedText timeline={tl} canvas={canvas} frame={frame} fontReady={fontReady} warmAhead={false}
                requireCanvas={activeTexts.length > 0} retryKey={retryKey}
                onPendingChange={setPending} onUnavailableChange={setUnavailable}>
                {hasCanvas ? <View accessibilityElementsHidden={waiting || unavailable}
                    importantForAccessibility={(waiting || unavailable) ? 'no-hide-descendants' : 'auto'}
                    style={[StyleSheet.absoluteFill, (waiting || unavailable) && { opacity: 0 }]}>
                    {activeTexts.map(item => <EditorTextOverlay canvas={canvas} key={item.id} item={item} frame={frame} fontReady={fontReady} />)}
                </View> : null}
            </PreparedText>
            {waiting ? <View style={styles.unavailable}><ActivityIndicator color={colors.accent} /></View> : null}
        </View>
        {waiting ? <Text style={styles.text} accessibilityLiveRegion={Platform.OS === 'android' && liveStatus ? 'polite' : undefined}>{t('editor.loadingmediapreview')}</Text> : null}
        {unavailable ? <View style={styles.diagramStatus}>
            <Text style={styles.text} accessibilityLiveRegion={Platform.OS === 'android' && liveStatus ? 'polite' : undefined}>{t('editor.previewunavailable')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('editor.retryNow'))}
                onPress={() => { setUnavailable(false); setRetryKey(count => count + 1); }}
                style={[styles.button, touchTarget]}>
                <Text style={styles.buttonText}>{t('editor.retryNow')}</Text>
            </Pressable>
        </View> : null}
    </View>;
}

export function TitlePositions({ plan, fontReady, onWaitingChange }: {
    plan: PlanResult; fontReady?(family: string): boolean; onWaitingChange?(waiting: boolean): void;
}) {
    const tl = plan.next;
    const placements = plan.placements ?? [];
    const [states, setStates] = useState<Record<string, DiagramState>>({});
    const handleState = useCallback((id: string, next: DiagramState) => {
        setStates(prev => prev[id] === next ? prev : { ...prev, [id]: next });
    }, []);
    const activeStates = placements.map(({ id }) => states[id] ?? 'waiting');
    const anyUnavailable = activeStates.some(value => value === 'unavailable');
    const anyWaiting = activeStates.some(value => value === 'waiting');
    useAnnouncement(placements.length ? (anyUnavailable ? t('editor.previewunavailable') : anyWaiting ? t('editor.loadingmediapreview') : null) : null, { onMount: true });
    useLayoutEffect(() => {
        onWaitingChange?.(placements.length > 0 && anyWaiting);
    }, [placements.length, anyWaiting, onWaitingChange]);
    if (!tl || !placements.length) return null;
    const mediaId = tl.video[0]?.mediaId;
    const source = mediaId ? tl.media[mediaId] : undefined;
    const ratio = canvasAspectRatio(plan.canvasAspect ?? tl.aspect, source?.width, source?.height) ?? 1;
    const firstUnavailableIndex = activeStates.indexOf('unavailable');
    const firstWaitingIndex = activeStates.indexOf('waiting');
    return <>{placements.map(({ id, frame, percent, title }, index) =>
        <View key={id}>
            <Text style={styles.text}>{t('editorAi.titlePosition', { title, frame, percent })}</Text>
            <TitlePositionDiagram id={id} tl={tl} ratio={ratio} frame={frame} fontReady={fontReady}
                liveStatus={activeStates[index] === 'unavailable' ? index === firstUnavailableIndex : index === firstWaitingIndex}
                onStateChange={handleState} />
        </View>)}</>;
}

type Snapshot = { timeline: Timeline; freshness: Freshness; canvas: Canvas };
const unchanged = (a: Snapshot, b: Snapshot) => sameRevision(a.freshness,b.freshness)
    && a.canvas.aspect_ratio === b.canvas.aspect_ratio && a.canvas.frame_rate === b.canvas.frame_rate;
const cleanInstruction = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
type Selection = { kind: 'video' | 'audio'; id: string };
function editableClip(timeline: Timeline, selection?: Selection) {
    if (!selection) return;
    const clip = timeline[selection.kind].find(item => item.id === selection.id);
    if (!clip || !timeline.tracks.some(track => track.id === clip.trackId && !track.locked && !track.hidden)) return;
    const media = clip.mediaId && timeline.media[clip.mediaId];
    if (!media || !media.hasAudio) return;
    return clip;
}
type Props = { hidden?: boolean; selection?: Selection; api: ApiClient; quote: AiEditQuote; fontReady?(family: string): boolean; snapshot(): Snapshot; apply(next: Timeline, expected: Freshness): DocumentApplyResult; onClose(keep?: boolean): void; onUnavailable(): void };
export function EditorAiEditSheet({ hidden = false, selection, api, quote: initialQuote, fontReady, snapshot, apply, onClose, onUnavailable }: Props) {
    const reduced = useReducedMotion();
    const insets = useOptionalSafeAreaInsets();
    const [quote, setQuote] = useState(initialQuote);
    const [instruction, setInstruction] = useState('');
    const [state, setState] = useState<'quoting' | 'idle' | 'sending' | 'pending' | 'error' | 'preview'>('quoting');
    const [message, setMessage] = useState('');
    const [refunded, setRefunded] = useState(false);
    const [preview, setPreview] = useState<PlanResult | null>(null);
    const [diagramWaiting, setDiagramWaiting] = useState(false);
    const [skipped, setSkipped] = useState(0);
    const key = useRef<PendingSend | null>(null), captured = useRef<Snapshot | null>(null), busy = useRef(false), live = useRef(true);
    const titleWarning = (timeline: Timeline) => !hasTitleTrack(timeline) ? t('editorAi.titleTrack')
        : !canMeasureTitle() ? t('editorAi.titleCheck') : '';
    // The parent replaces snapshot on document changes. Typing only re-renders this sheet.
    const [refresh, setRefresh] = useState(0);
    const displayed = useMemo(()=>snapshot(), [snapshot, refresh]);
    const [local, setLocal] = useState<{ source: Snapshot; target: Selection } | null>(null);
    const [completed, setCompleted] = useState('');
    const [cost, setCost] = useState('');
    const unavailable = titleWarning(displayed.timeline);
    const warning = unavailable;
    const clip = unavailable ? editableClip(displayed.timeline, selection) : undefined;
    const refused = !!completed && completed === cleanInstruction(instruction);
    const returnHint = hidden && state === 'pending' ? t('editorAi.pendingReturn',{action:t('editorAi.describe')}) : null;
    const changeWords = refused ? t('editorAi.changeWords') : '';
    const feedback = [message || (state === 'preview' ? '' : warning), changeWords].filter(Boolean).join(' ');
    useAnnouncement(hidden ? returnHint : feedback);
    // A queued tap must belong to this presentation and request state, even after reopening.
    const presentation = useMemo(() => ({ hidden, state }), [hidden, state]);
    const active = useRef<typeof presentation | null>(null);
    useLayoutEffect(() => {
        active.current = hidden ? null : presentation;
        return () => { active.current = null; };
    }, [hidden, presentation]);
    const unresolved = state === 'sending' || state === 'pending';
    useAnnouncement(hidden ? null : state === 'preview' ? t('editorAi.preview') : state === 'idle' && !unavailable ? t('editorAi.instruction') : null);
    useEffect(() => {
        live.current = true;
        void fetchAiEditQuote(api).then(value => {
            if (!live.current) return;
            if (!value) { onUnavailable(); return; }
            setQuote(value); setState('idle');
        }).catch(error => { if (live.current) { setMessage(aiEditMessage(error)); setState('error'); } });
        return () => { live.current = false; };
    }, [api]); // An open sheet retains its request snapshot; parent owns account/project lifetime.
    const receive = (result: AiEditOutcome) => {
        if (!live.current) return;
        if (result.status !== 'completed' && result.status !== 'failed') { setMessage(t('editorAi.pending')); setState('pending'); return; }
        if (result.status === 'failed') {
            setRefunded(result.refunded === true);
            if (result.refunded) key.current = null;
            setMessage(t('editorAi.failed')); setState(result.refunded ? 'error' : 'pending'); return;
        }
        const expected = captured.current;
        if (!expected) return;
        const latest = snapshot();
        const paid = Number.isSafeInteger(result.credits) && result.credits > 0 && !result.refunded
            ? t('editorAi.requestCost', { n: result.credits }) : '';

        setRefresh(value => value + 1);
        setCost(paid);
        const checked = measuredPlan(checkPlan(expected.timeline, result.plan, expected.freshness,
            unchanged(expected,latest) ? latest.freshness : undefined, expected.canvas.aspect_ratio));
        if (!checked.ok) {
            setCompleted(cleanInstruction(instruction));
            setMessage([checked.error, paid].filter(Boolean).join(' '));
            setState('error');
            return;
        }
        setMessage(''); setRefunded(false);
        setDiagramWaiting(Boolean(checked.placements?.length));
        setPreview(checked); setSkipped(result.skipped?.length ?? 0); setState('preview');
    };
    const failed = (error: unknown) => {
        if (!live.current) return;
        const refund = error instanceof ApiError && error.body.refunded === true;
        setRefunded(refund);
        if (refund) key.current = null;
        if (error instanceof ApiError && error.code === 'price_changed' && Number.isSafeInteger(error.body.credits) && Number(error.body.credits) > 0) {
            setQuote(q => ({ ...q, credits: Number(error.body.credits) }));
        }
        setMessage(aiEditMessage(error));
        setState(error instanceof ApiError && ['outcome_pending', 'refund_pending'].includes(error.code) ? 'pending' : 'error');
    };
    // Local previews never touch the free-text draft or the last paid request identity.
    const previewVolume = (volume: number) => {
        if (!live.current || !selection || busy.current || unresolved || preview) return;
        const source = snapshot();
        if (!unchanged(displayed,source) || !editableClip(source.timeline,selection)) {
            setRefresh(value => value + 1);
            setMessage(t('editorAi.stale'));
            return;
        }
        const plan = checkPlan(source.timeline, { commands: [{op:'setVolume', ...selection, volume}] });
        if (!plan.ok) { setMessage(plan.error || t('editorAi.unusable')); return; }
        setLocal({source,target:selection}); setCost('');
        setMessage(''); setRefunded(false); setSkipped(0);
        setPreview(plan); setState('preview');
    };
    const returnToDraft = (feedback = '') => {
        setLocal(null); setPreview(null); setDiagramWaiting(false); setState('idle'); setMessage(feedback);
        setRefresh(value => value + 1);
    };
    const send = async () => {
        if (active.current !== presentation || !live.current || busy.current || hidden || unresolved || preview || refused || !cleanInstruction(instruction)) return;
        const current = snapshot();
        const reason = titleWarning(current.timeline);
        if (reason || unavailable || !unchanged(displayed,current)) {
            setRefresh(value => value + 1);
            setMessage(reason || t('editorAi.stale'));
            return;
        }
        setCompleted('');
        setCost('');
        busy.current = true; setState('sending'); setMessage(''); setRefunded(false); setPreview(null);
        captured.current = current;
        key.current = aiEditKeyFor(key.current, instruction, captured.current.timeline, randomUUID);
        try { receive(await runAiEdit(api, { instruction, timeline: captured.current.timeline, key: key.current.key, expectedCredits: quote.credits, accountId: captured.current.freshness.accountId })); }
        catch (error) { failed(error); }
        finally { busy.current = false; }
    };
    const recover = async () => {
        if (active.current !== presentation || hidden || busy.current || !key.current || !captured.current) return;
        busy.current = true;
        try { receive(await recoverAiEdit(api, key.current.key, captured.current.freshness.accountId)); }
        catch (error) {
            if (error instanceof ApiError && error.status === 410) failed(error);
            else if (live.current) { setState('pending'); setMessage(t('editorAi.pending')); }
        } finally { busy.current = false; }
    };
    const retryPending = async () => {
        if (active.current !== presentation || !live.current || busy.current || state !== 'pending' || !key.current || !captured.current) return;
        const latest = snapshot();
        const reason = titleWarning(latest.timeline);
        if (!unchanged(captured.current,latest) || reason || unavailable) {
            setRefresh(value => value + 1);
            setMessage(reason || t('editorAi.pending'));
            return;
        }
        // A POST that never arrived has no status to poll. Retry its exact identity;
        // keep the captured document locked until an outcome is confirmed.
        busy.current = true; setState('sending');
        try { receive(await runAiEdit(api, { instruction, timeline: captured.current.timeline, key: key.current.key, expectedCredits: quote.credits, accountId: captured.current.freshness.accountId })); }
        catch (error) {
            failed(error);
            if (live.current && !(error instanceof ApiError && error.body.refunded === true)) setState('pending');
        } finally { busy.current = false; }
    };
    useEffect(() => {
        if (hidden || state !== 'pending') return;
        const timer = setInterval(() => void recover(), 5000);
        return () => clearInterval(timer);
    }, [state, hidden]);
    const commit = () => {
        const expected = local?.source ?? captured.current;
        // Recheck immediately before the editor's one history entry, including account and project.
        if (diagramWaiting || !expected || !preview?.next) return;
        const current = snapshot();
        if (local && (!unchanged(expected,current) || local.target.kind !== selection?.kind ||
            local.target.id !== selection?.id || !editableClip(current.timeline,selection))) {
            returnToDraft(t('editorAi.stale')); return;
        }
        if (!unchanged(expected, current)) {
            setMessage(t('editorAi.stale')); setPreview(null); setState('error'); return;
        }
        const result = apply(preview.next, expected.freshness);
        if (result.status === 'refused') { setMessage(t(`editorEditGate.${result.reason}`)); return; }
        if (result.status === 'stale') { setMessage(t('editorAi.stale')); return; }
        if (result.status === 'accepted') {
            if (local) returnToDraft(t('editorAi.applied'));
            else onClose();
        }
    };
    const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={[styles.button, touchTarget, disabled && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
    const price = t('editorAi.price', { n: quote.credits });
    const sheetInsets = bottomSheetSafePadding(insets, ds.space.gutter, ds.space.gutter, ds.space.xxxl);
    // Keep the original key, price and snapshot in this editor session. Hidden sheets never poll.
    if (hidden) return returnHint ? <Text style={styles.muted} accessibilityLiveRegion="polite">{returnHint}</Text> : null;
    const close = () => {
        if (active.current !== presentation || state === 'sending') return;
        active.current = null;
        onClose(state === 'pending' || refused);
    };
    return <Modal visible transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={close} accessibilityViewIsModal>
        <KeyboardScreen><View style={styles.backdrop}><View style={styles.sheet}><KeyboardFormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, sheetInsets]}>
            <Text variant="title2" accessibilityRole="header" style={styles.heading}>{t('editorAi.describe')}</Text>
            {state !== 'preview' ? <>
                {unavailable && <Text style={styles.text}>{t('editorAi.draftLabel')}</Text>}
                <TextInput accessibilityHint={unavailable ? rawText(t('editorAi.draftLabel')) : undefined} accessibilityLabel={rawText(t('editorAi.instruction'))} multiline maxLength={500} editable={!unresolved && state !== 'quoting'} value={instruction} onChangeText={value => {
                    if (unresolved) return;
                    setInstruction(value); setMessage(''); setRefunded(false);
                }} style={styles.input} placeholder={rawText(t('editorAi.instruction'))} placeholderTextColor={colors.muted} />
                <Text style={styles.muted}>{t('editorAi.counter', { n: instruction.length })}</Text>
                {unavailable && !unresolved ? <>
                    <Text style={styles.muted}>{t('editorAi.localDraft')}</Text>
                    {clip ? <>{[0, 50, 100].filter(n => clip.volume !== n / 100).map(n =>
                        <View key={n}>{button(t('editorAi.clipVolume',{n}), () => previewVolume(n / 100), state === 'quoting')}</View>)}</>
                        : <Text style={styles.muted}>{t('editorAi.selectClip')}</Text>}
                </> : <>
                    <Text style={[styles.text, { color: colors.money }]}>{price}</Text>
                    <Text style={styles.muted}>{t('editorAi.privacy')}</Text>
                </>}
                {!!changeWords && <Text style={styles.text} accessibilityLiveRegion="polite">{changeWords}</Text>}
                {warning && !unresolved && !message.includes(warning) ? <Text accessibilityLiveRegion="polite" style={styles.text}>{warning}</Text> : null}
                {state === 'quoting' || state === 'sending' ? <><ActivityIndicator color={colors.accent} /><Text accessibilityLiveRegion="polite" style={styles.text}>{t(state === 'quoting' ? 'editorAi.quoting' : 'editorAi.sending')}</Text></> : null}
                {state === 'pending' ? <>{button(t('editorAi.checkStatus'), () => void recover())}
                    {button(t('editorAi.repeat',{price}), () => void retryPending(), !!unavailable)}</>
                    : unavailable ? null : button(t('editorAi.send', {price}), () => void send(),
                        state === 'quoting' || unresolved || refused || !cleanInstruction(instruction))}
            </> : <>
                <Text variant="title2" accessibilityRole="header" style={styles.heading}>{t('editorAi.preview')}</Text>
                <Text style={styles.text}>{planSummary(preview!)}</Text>
                {preview!.steps.map(step => <Text key={step.index} style={styles.text}>{step.destructive ? `${t('editorAi.destructive')} · ` : ''}{step.text}</Text>)}
                <TitlePositions plan={preview!} fontReady={fontReady} onWaitingChange={setDiagramWaiting} />
                <Text style={styles.muted}>{t('editorAi.skipped', { n: skipped })}</Text>
                {button(t('editorAi.apply'), commit, diagramWaiting)}
                {button(t('editorAi.discard'), local ? () => returnToDraft() : () => onClose())}
            </>}
            {message === t('editorAi.stale') && !local && !!cost && <Text style={styles.text}>{cost}</Text>}
            {!!message && <Text accessibilityRole="alert" style={styles.text}>{message}</Text>}
            {refunded && <Text accessibilityLiveRegion="polite" style={styles.text}>{t('editorAi.notCharged')}</Text>}
            {state !== 'preview' && button(t('editorSimple.close'), close, state === 'sending')}
        </KeyboardFormScrollView></View></View></KeyboardScreen>
    </Modal>;
}
const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: tokensForScheme('dark').scrim },
    sheet: { maxHeight: '90%', backgroundColor: colors.surface, borderTopLeftRadius: ds.radius.lg, borderTopRightRadius: ds.radius.lg },
    content: { padding: ds.space.gutter, paddingBottom: ds.space.xxxl, gap: ds.space.md },
    heading: { color: colors.text, ...text.title2 }, text: { color: colors.text, ...text.body }, muted: { color: colors.muted, ...text.footnote },
    input: { minHeight: 110, color: colors.text, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: ds.radius.sm, padding: ds.space.md, ...text.body, textAlignVertical: 'top' },
    button: { minHeight: 52, borderRadius: ds.radius.sm, padding: ds.space.md, alignItems: 'center', backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1 },
    buttonText: { color: colors.accent, ...text.bodyStrong }, disabled: { opacity: .45 },
    unavailable: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', padding: ds.space.sm },
    diagramBlock: { gap: ds.space.sm },
    diagramStatus: { gap: ds.space.sm },
});

// Availability is scoped to this editor session; no quoted price or result is persisted.
export function useAiEditAvailability(api: ApiClient, projectId: string) {
    const [aiQuote, setAiQuote] = useState<AiEditQuote | null>(null);
    const [retained, setRetained] = useState(false);
    const [aiEditOpen, setAiEditOpen] = useState(false);
    useEffect(() => {
        let live = true;
        setAiQuote(null); setAiEditOpen(false); setRetained(false);
        if (EDITOR_AI_EDIT_ENABLED) void fetchAiEditQuote(api).then(value => { if (live) setAiQuote(value); }).catch(() => {});
        const unsubscribe = subscribeCacheUser(() => { live = false; setAiQuote(null); setAiEditOpen(false); setRetained(false); });
        return () => { live = false; unsubscribe(); };
    }, [api, projectId]);
    return { aiQuote, setAiQuote, aiEditOpen, setAiEditOpen, retained, setRetained };
}
