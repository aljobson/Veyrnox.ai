import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

export function OpeningComparison({ api, uris, both, shorter, first, second, onClose, onApply, canvasAspect, refunded }: Props) {
    const [store, setStore] = useState(() => createFrameStore(0, true));
    const [version, setVersion] = useState({ short: false, id: 0 });
    const [playing, setPlaying] = useState(false);
    const [fallback, setFallback] = useState(false);
    const [failure, setFailure] = useState('');
    const [joining,setJoining] = useState(false);
    const [ready, setReady] = useState(false);
    const insets = useOptionalSafeAreaInsets();
    const { short, id } = version;
    const timeline = short ? shorter : both;
    const playable = shorter.video.length > 0 && shorter.video.every(clip => clip.len > 3);
    const reason = !playable ? t('bestCut.tiny') : failure || (!ready ? t('editor.loadingmediapreview') : undefined);
    const [retired, setRetired] = useState(false);
    const current = useRef({ store, expected: both.video.find(c => c.start === 0)?.id, proof: undefined as string | undefined, id: 0, ready: false, failed: false, replay: false, live: true });
    useLayoutEffect(() => {
        const guard = current.current;
        guard.live = true;
        return () => { guard.live = false; };
    }, []);
    const select = useCallback((next: boolean, replay = false) => {
        const guard = current.current;
        if (!guard.live || guard.id !== id || (guard.failed && !replay)) return;
        if (next && (!playable || failure || (!guard.ready && !(joining && replay)))) return;
        setJoining(false);
        guard.expected = (next ? shorter : both).video.find(c => c.start === 0)?.id;
        guard.proof = undefined;
        guard.ready = false;
        setRetired(false);
        guard.replay = replay;
        if (replay && (guard.failed || failure)) {
            guard.failed = false;
            setFailure('');
        }
        guard.id++;
        setReady(false);
        setPlaying(false);
        store.comparison.retire();
        guard.store = createFrameStore(0, !next);
        setStore(guard.store);
        setVersion({ short: next, id: guard.id });
    }, [id, store, joining, both, shorter, playable, failure]);
    const readiness = useCallback((value: boolean, clipId?: string) => {
        const guard = current.current;
        if (!guard.live || guard.id !== id) return;
        if (value && (guard.failed || !clipId || clipId !== guard.expected)) return;
        guard.proof = value ? clipId : undefined;
        if (value && guard.replay) {
            guard.replay = false;
            setPlaying(true);
        }
        if (value) setJoining(false);
        guard.ready = value;
        setReady(value);
    }, [id]);
    const fail = useCallback(() => {
        const guard = current.current;
        if (!guard.live || guard.id !== id || guard.failed) return;
        guard.replay = false;
        setJoining(false);
        guard.failed = !short;
        store.comparison.retire();
        setRetired(!short);
        readiness(false);
        setPlaying(false);
        setFallback(short);
        setFailure(short ? t('bestCut.secondUnavailable') : t('editor.previewunavailable'));
        if (short) select(false);
    }, [id, readiness, select, short, store]);
    useAnnouncement(failure, { everywhere: true });
    useEffect(() => {
        if (!playing || !ready) return;
        const timer = setInterval(() => {
            const guard = current.current;
            if (!guard.live || !guard.ready || store.comparison.held || id !== guard.id) return;
            const next = store.get() + 1;
            if (next >= framesIn(timeline)) { select(short); return; }
            // Close the gate before publishing a cut, even if React defers rendering.
            const incoming = timeline.video.find(clip => clip.start === next);
            if (incoming) {
                guard.expected = incoming.id;
                setJoining(true);
                readiness(false);
            }
            store.set(next);
        }, 1000 / timeline.fps);
        return () => clearInterval(timer);
    }, [timeline, playing, ready, id, store, readiness, select, short]);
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
            {playable ? <Text>{t('bestCut.listen')}</Text> : null}
            <Chip selected={!short} label={t('bestCut.both')} onPress={() => select(false)} />
            <Chip accessibilityHint={reason} selected={short} disabled={!playable || !!failure || !ready} label={t('bestCut.second')} onPress={() => select(true)} />
            <Text>{short ? t('bestCut.skipped') : t('bestCut.kept')}. {first}</Text>
            <Text>{t('bestCut.kept')}. {second}</Text>
            {!playable ? <Text>{t('bestCut.tiny')}</Text> : null}
            {failure ? <Text>{failure}</Text> : null}
            <View style={{ height: 190 }}>
                <BestCutCanvas aspect={timeline.aspect === 'source' ? canvasAspect ?? '16:9' : timeline.aspect}>
                    {retired ? <View style={{flex:1, backgroundColor:'#000000'}} /> : <PlaybackPreview key={id} frameStore={store} timeline={timeline} api={api} prepareCuts playing={playing && (ready || joining)}
                        onPreviewReady={readiness} onPreviewError={fail} localMediaUris={uris} />}
                </BestCutCanvas>
            </View>
            {!ready && !joining && (!failure || fallback)
                ? <Text variant="caption" accessibilityLiveRegion={playing ? 'none' : 'polite'}>{t('editor.loadingmediapreview')}</Text>
                : <PreviewPosition store={store} fps={timeline.fps} total={framesIn(timeline)} />}
            <Button variant="secondary" disabled={!ready && !joining} label={playing ? t('editor.pause') : t('editor.play')} onPress={() => {
                if (!store.comparison.live) return;
                if (playing) {
                    readiness(false);
                    store.comparison.pause();
                } else {
                    if (!store.comparison.valid()) return;
                    store.comparison.held = false;
                }
                setPlaying(!playing);
            }} />
            <Button variant="tertiary" disabled={!ready && !joining && (!failure || fallback)} label={failure ? t('bestCut.retryPreview') : t('bestCut.replay')} onPress={() => select(short, true)} />
            <Button disabled={short && !ready} label={short ? t('bestCut.applySecond') : t('bestCut.applyBoth')} onPress={() => {
                const guard = current.current;
                if (!guard.live || guard.id !== id || (short && (!playable || !store.comparison.valid() || guard.proof !== guard.expected || !guard.ready || guard.failed))) return;
                guard.live = false;
                store.comparison.retire();
                setPlaying(false);
                onApply(short);
            }} />
        </ScrollView>
    </Modal>;
}
