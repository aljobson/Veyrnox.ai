import { useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { t } from '../../lib/i18n';
import { modalSafePadding } from '../../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { framesIn, type Timeline } from '../../lib/nativeEditorModel';
import { studioColors } from '../../theme';
import { Button, Chip, Text } from '../ui';
import { createFrameStore } from './editorFrameStore';
import { PlaybackPreview } from './EditorPlayback';
import { BestCutCanvas, PreviewPosition } from './BestCutCanvas';

type Props = {
    api: ApiClient; uris: Record<string, string>; both: Timeline; shorter: Timeline;
    canvasAspect?: Timeline['aspect']; refunded?: number;
    first: string; second: string; onClose(): void; onApply(shorter: boolean): void;
};

function exceedsHoldBudget(timeline: Timeline) {
    let end = -1, frames = 0;
    for (const clip of [...timeline.video].sort((a, b) => a.start - b.start)) {
        frames = clip.len <= 3 ? (clip.start === end ? frames : 0) + clip.len : 0;
        if (frames * 10 > timeline.fps) return true;
        end = clip.start + clip.len;
    }
    return false;
}

export function OpeningComparison({ api, uris, both, shorter, first, second, onClose, onApply, canvasAspect, refunded }: Props) {
    const [store, setStore] = useState(() => createFrameStore(0, true));
    const [version, setVersion] = useState({ short: false, id: 0 });
    const [playing, setPlaying] = useState(false);
    const [fallback, setFallback] = useState(false);
    const [failure, setFailure] = useState('');
    const [joining,setJoining] = useState(false);
    const [ready, setReady] = useState(false);
    const [pauseVerified, setPauseVerified] = useState(false);
    const insets = useOptionalSafeAreaInsets();
    const { short, id } = version;
    const timeline = short ? shorter : both;
    const blocked = useMemo(() => exceedsHoldBudget(both), [both]);
    const playable = !blocked && shorter.video.length > 0 && shorter.video.every(clip => clip.len > 3);
    const [textPending, setTextPending] = useState(false);
    const [clockRevision, setClockRevision] = useState(0);
    const [slow, setSlow] = useState<string | null>(null);
    const freezeClock = useRef<(() => void) | null>(null);
    const remainder = useRef(0);
    const [retired, setRetired] = useState(false);
    const current = useRef({ store, textPending: false, expected: both.video.find(c => c.start === 0)?.id, proof: undefined as string | undefined, id: 0, ready: false, failed: false, replay: false, live: true, pauseVerified: false });
    useLayoutEffect(() => {
        const guard = current.current;
        guard.live = true;
        return () => { guard.live = false; };
    }, []);
    const select = useCallback((next: boolean, replay = false, finished = false) => {
        const guard = current.current;
        if (!guard.live || guard.id !== id || (guard.failed && !replay)) return;
        if (next && (!playable || failure || (!guard.ready && !((joining || pauseVerified) && (replay || (finished && short)))))) return;
        freezeClock.current?.();
        remainder.current = 0;
        setJoining(false);
        guard.pauseVerified = false;
        setPauseVerified(false);
        guard.expected = (next ? shorter : both).video.find(c => c.start === 0)?.id;
        guard.proof = undefined;
        guard.ready = false;
        setRetired(false);
        guard.replay = replay;
        if (replay && (guard.failed || failure)) {
            guard.failed = false;
            setFallback(false);
            setFailure('');
        }
        guard.textPending = false;
        setTextPending(false);
        guard.id++;
        setReady(false);
        setPlaying(false);
        store.comparison.retire();
        guard.store = createFrameStore(0, !next);
        setStore(guard.store);
        setVersion({ short: next, id: guard.id });
    }, [id, store, joining, pauseVerified, both, shorter, playable, failure]);
    // Hold the comparison clock for the same caption wait as the active player.
    const onTextPending = useCallback((pending: boolean) => {
        const guard = current.current;
        if (!guard.live || guard.id !== id || guard.textPending === pending) return;
        guard.textPending = pending;
        setTextPending(pending);
        if (pending) freezeClock.current?.();
        setClockRevision(revision => revision + 1);
    }, [id]);
    const readiness = useCallback((value: boolean, clipId?: string) => {
        const guard = current.current;
        if (!guard.live || guard.id !== id) return;
        if (value && (guard.failed || !clipId || clipId !== guard.expected)) return;
        if (!value && guard.ready) {
            freezeClock.current?.();
            // Loading and ready may be delivered in the same React batch.
            setClockRevision(revision => revision + 1);
        }
        const anchor = guard.store.comparison.anchor;
        if (value && anchor && anchor.id === clipId) {
            guard.store.comparison.anchor = null;
            remainder.current = anchor.fractionMs;
            guard.store.set(anchor.frame);
        }
        guard.proof = value ? clipId : undefined;
        if (value && guard.replay) {
            guard.replay = false;
            setPlaying(true);
        }
        if (value) {
            setJoining(false);
            if (!guard.store.comparison.held) {
                guard.pauseVerified = false;
                setPauseVerified(false);
            }
        }
        guard.ready = value;
        setReady(value);
    }, [id]);
    const fail = useCallback(() => {
        const guard = current.current;
        if (!guard.live || guard.id !== id || guard.failed) return;
        guard.replay = false;
        setJoining(false);
        guard.pauseVerified = false;
        setPauseVerified(false);
        guard.failed = !short;
        store.comparison.retire();
        setRetired(!short);
        readiness(false);
        setPlaying(false);
        setFallback(short);
        setFailure(store.comparison.held ? (short ? t('bestCut.secondPauseFailed') : t('bestCut.pauseFailed')) :
            short ? t('bestCut.secondUnavailable') : t('editor.previewunavailable'));
        if (short) select(false);
    }, [id, readiness, select, short, store]);
    useAnnouncement(failure, { everywhere: true });
    // One deadline per selection or active join, including missing media and missing first frames.
    const [cut, setCut] = useState(0);
    const pausedHold = !playing && store.comparison.held && pauseVerified;
    const checking = store.comparison.held && !ready && !pauseVerified && !retired;
    const noticeId = id + '/' + cut;
    const delayed = slow === noticeId && !ready && !retired && !checking && !blocked && !pausedHold;
    const loading = delayed ? t('bestCut.stillLoading') : t('editor.loadingmediapreview');
    useAnnouncement(delayed && !failure ? loading : null, { everywhere: true, eventKey: noticeId });
    const resumeGuidance = pausedHold && !ready && !failure && !retired ? t('bestCut.listen') : undefined;
    const reason = blocked ? t('bestCut.holdLimit') : !playable ? t('bestCut.tiny') : checking ? t('bestCut.checkPosition') :
        failure || resumeGuidance || (!ready ? loading : undefined);
    useLayoutEffect(() => {
        const guard = current.current;
        guard.store.comparison.pauseVerified = clipId => {
            if (!guard.live || guard.id !== id || guard.failed || !guard.store.comparison.live ||
                !guard.store.comparison.held || clipId !== guard.expected) return;
            guard.pauseVerified = true;
            setPauseVerified(true);
        };
        return () => { guard.store.comparison.pauseVerified = null; };
    }, [store, id]);
    useEffect(() => {
        setSlow(null);
        if (ready || retired || blocked || pausedHold) return;
        const notice = setTimeout(() => {
            const guard = current.current;
            if (guard.live && guard.id === id && !guard.ready && store.comparison.live && !(store.comparison.held && guard.pauseVerified))
                setSlow(noticeId);
        }, 1500);
        const timer = setTimeout(() => {
            const guard = current.current;
            if (guard.live && guard.id === id && !guard.ready && store.comparison.live && !(store.comparison.held && guard.pauseVerified)) fail();
        }, 3000);
        return () => { clearTimeout(notice); clearTimeout(timer); };
    }, [ready, retired, id, noticeId, store, fail, blocked, pausedHold]);
    const advance = useCallback((boundary: number) => {
        if (!current.current.live || !store.comparison.live || store.comparison.held || id !== current.current.id) return;
        const guard = current.current;
        freezeClock.current?.();
        remainder.current = 0;
        guard.store.comparison.anchor = null;
        guard.pauseVerified = false;
        setPauseVerified(false);
        if (boundary >= framesIn(timeline)) { select(short, false, true); return; }
        const incoming = timeline.video.find(clip => clip.start === boundary);
        if (!incoming) { fail(); return; }
        guard.expected = incoming.id;
        readiness(false);
        if (!store.comparison.handoff()) { fail(); return; }
        if (!store.comparison.live) return;
        setJoining(true);
        setCut(value => value + 1);
        store.set(boundary);
    }, [store, id, timeline, select, short, fail, readiness]);
    useLayoutEffect(() => {
        if (!playing || !joining || ready) return;
        // A short join can run in full before JS gets its first progress sample.
        // Advance only from that player, without granting Apply or skipping its successor.
        store.comparison.finishedJoin = clipId => {
            const guard = current.current;
            const clip = timeline.video.find(item => item.id === clipId);
            if (!clip || guard.expected !== clipId || guard.id !== id || !guard.live ||
                guard.failed || store.comparison.held || !store.comparison.live) return false;
            advance(clip.start + clip.len);
            return true;
        };
        return () => { store.comparison.finishedJoin = null; };
    }, [playing, joining, ready, store, timeline, id, advance, cut]);
    useLayoutEffect(() => {
        if (!playing || !ready || current.current.textPending) return;
        const origin = store.get();
        const epoch = performance.now() - remainder.current;
        const end = framesIn(timeline);
        const boundary = timeline.video.reduce((at, clip) =>
            clip.start > origin ? Math.min(clip.start, at) : at, end);
        const period = 1000 / timeline.fps;
        let timer: ReturnType<typeof setTimeout>;
        let live = true;
        // Preserve sub-frame active time, even when React commits a hold after the last tick.
        const freeze = () => {
            if (!live) return;
            live = false;
            clearTimeout(timer);
            remainder.current = Math.max(0, performance.now() - epoch - (store.get() - origin) * period);
        };
        freezeClock.current = freeze;
        const tick = () => {
            const guard = current.current;
            if (!live || !guard.live || !guard.ready || !store.comparison.live || store.comparison.held || id !== guard.id) return;
            const elapsed = performance.now() - epoch;
            const next = Math.min(boundary, origin + Math.floor(elapsed * timeline.fps / 1000));
            if (next === boundary) { advance(boundary); return; }
            if (next > store.get()) store.set(next);
            timer = setTimeout(tick, Math.max(1, Math.ceil((next - origin + 1) * period - elapsed)));
        };
        timer = setTimeout(tick, Math.max(1, Math.ceil(period - remainder.current)));
        return () => { freeze(); freezeClock.current = null; };
    }, [timeline, playing, ready, id, store, advance, cut, clockRevision]);
    const close = () => {
        const guard = current.current;
        if (!guard.live) return;
        guard.live = false;
        guard.replay = false;
        guard.store.comparison.retire();
        onClose();
    };
    return <Modal visible onRequestClose={close}>
        <ScrollView style={{ backgroundColor: studioColors.background }} contentContainerStyle={{ ...modalSafePadding(insets), gap: 12 }}>
            <Button variant="tertiary" label={t('bestCut.close')} onPress={close} />
            <Text variant="title3">{t('bestCut.openings')}</Text>
            {refunded && refunded > 0 ? <Text variant="bodyStrong">{refunded === 1 ? t('bestCut.oneRefund') : t('bestCut.refunded', { n: refunded })}</Text> : null}
            {!blocked && timeline.video.some(clip => clip.len <= 3) ? <Text>{t('bestCut.silentStill')}</Text> : null}
            {playable ? <Text>{t('bestCut.listen')}</Text> : null}
            <Chip selected={!short} label={t('bestCut.both')} onPress={() => select(false)} />
            <Chip accessibilityHint={reason} selected={short} disabled={!playable || !!failure || !ready} label={t('bestCut.second')} onPress={() => select(true)} />
            <Text>{short ? t('bestCut.skipped') : t('bestCut.kept')}. {first}</Text>
            <Text>{t('bestCut.kept')}. {second}</Text>
            {!playable ? <Text>{reason}</Text> : null}
            {failure ? <Text>{failure}</Text> : null}
            {!blocked && <>
            <View style={{ height: 190 }}>
                <BestCutCanvas aspect={timeline.aspect === 'source' ? canvasAspect ?? '16:9' : timeline.aspect}>
                    {retired ? <View style={{flex:1, backgroundColor:'#000000'}} /> : <PlaybackPreview key={id} frameStore={store} timeline={timeline} api={api} prepareCuts playing={playing && !store.comparison.held}
                        onTextPending={onTextPending} onTextTimeout={fail} onPreviewReady={readiness} onPreviewError={fail} localMediaUris={uris} />}
                </BestCutCanvas>
            </View>
            {checking ? <Text accessibilityLiveRegion="polite">{t('bestCut.checkPosition')}</Text> : !ready && (!joining || delayed) && !pausedHold && (!failure || fallback)
                ? <Text variant="caption" accessibilityLiveRegion={playing || delayed ? 'none' : 'polite'}>{loading}</Text>
                : <PreviewPosition store={store} fps={timeline.fps} total={framesIn(timeline)} />}
            <Button variant="secondary" disabled={!ready && !joining && !pauseVerified} label={playing ? t('editor.pause') : t('editor.play')} onPress={() => {
                if (!store.comparison.live) return;
                if (playing) {
                    freezeClock.current?.();
                    const still = !short && ready && timeline.video.some(clip => clip.id === current.current.expected && clip.len <= 3);
                    current.current.pauseVerified = false;
                    setPauseVerified(false);
                    if (!still) readiness(false);
                    store.comparison.pause();
                } else {
                    if (!store.comparison.valid()) return;
                    current.current.pauseVerified = false;
                    setPauseVerified(false);
                    store.comparison.held = false;
                }
                setPlaying(!playing);
            }} />
            <Button variant="tertiary" disabled={!ready && !joining && !pauseVerified && !failure} label={failure ? t('bestCut.retryPreview') : t('bestCut.replay')} onPress={() => select(short, true)} />
            </>}
            <Button accessibilityHint={short && (!ready || textPending) ? reason : undefined} disabled={short && (!ready || textPending)} label={short ? t('bestCut.applySecond') : t('bestCut.applyBoth')} onPress={() => {
                const guard = current.current;
                if (!guard.live || guard.id !== id || (short && (!playable || guard.textPending || !store.comparison.valid() || guard.proof !== guard.expected || !guard.ready || guard.failed))) return;
                guard.live = false;
                store.comparison.retire();
                setPlaying(false);
                onApply(short);
            }} />
        </ScrollView>
    </Modal>;
}
