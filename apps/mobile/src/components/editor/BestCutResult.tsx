import { useEffect, useState } from 'react';
import { useWindowDimensions, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Icon, Text } from '../ui';
import type { ApiClient } from '../../lib/api';
import { framesIn, type Timeline } from '../../lib/nativeEditorModel';
import { bestCutWarningKey, type BestCutPlan } from '../../lib/bestCutPlan';
import { t } from '../../lib/i18n';
import { nothingWasCut } from '../../lib/bestCutClean';
import { createFrameStore } from './editorFrameStore';
import { PlaybackPreview, PlaybackTransport } from './EditorPlayback';
import { studioColors as colors } from '../../theme';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { modalSafePadding } from '../../lib/modalLayout';
import { StatusBar } from 'expo-status-bar';
import { BestCutCanvas, PreviewPosition } from './BestCutCanvas';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';
export function BestCutResult({ saveError, problem, onUndo, onBack, before, after, plan, api, uris, onOpen, onCreateAnother, captionsOmitted, refunded }: { saveError?: string | null; problem?: string | null; onUndo(): void; onBack(): void; onOpen(): void; onCreateAnother(instruction?: string): void; before: Timeline; after: Timeline; plan: BestCutPlan | null; api: ApiClient; uris: Record<string, string>; captionsOmitted?: boolean; refunded?: number }) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useOptionalSafeAreaInsets();
    const [open, setOpen] = useState(false), [view, setView] = useState<'before' | 'after'>('after');
    const [playing, setPlaying] = useState(false), [store] = useState(createFrameStore);
    const timeline = view === 'before' ? before : after, total = framesIn(timeline);
    const { fontScale, width, height } = useWindowDimensions();
    const compact = fontScale > 1.35 || height < 400 || width < 350;
    const refund = refunded && refunded > 0 ? refunded === 1 ? t('bestCut.oneRefund') : t('bestCut.refunded', { n: refunded }) : '';
    useEffect(() => { if (!playing) return; const timer = setInterval(() => { const next = store.get() + 1; if (next >= total) { setPlaying(false); store.set(0); } else store.set(next); }, 1000 / timeline.fps); return () => clearInterval(timer); }, [playing, open, total, timeline.fps, store]);
    const show = (next: 'before' | 'after' = 'after') => { onOpen(); setPlaying(false); setView(next); store.set(0); setOpen(true); };
    const details = <>
        {problem ? <Text accessibilityRole="alert" tone="danger">{problem}</Text>
            : saveError ? <Text tone="danger">{saveError}</Text> : null}
        {refund ? <Text variant="bodyStrong">{refund}</Text> : null}
        {plan?.warnings.map(w => <Text key={w}>{t(bestCutWarningKey(w))}</Text>)}
        {plan && nothingWasCut(plan, after) ? <Text>{t('bestCut.alreadyClean')}</Text> : null}
        {captionsOmitted ? <Text>{t('bestCut.captionsOmitted')}</Text> : null}
    </>;
    const closeReview = () => { setPlaying(false); setView('after'); store.set(0); setOpen(false); };
    return <View style={[styles.screen, { flex: 1, gap: 8 }, modalSafePadding(insets, 12)]}>
        <StatusBar style="light" />
        <View style={{ flex: 2, overflow: 'hidden' }}>
            {!open && <BestCutCanvas aspect={after.aspect}><PlaybackPreview frameStore={store} timeline={after} api={api} playing={playing} localMediaUris={uris} /></BestCutCanvas>}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Pressable accessibilityRole="button" accessibilityLabel={playing ? t('editor.pause') : t('editor.play')}
                style={styles.close} onPress={() => setPlaying(!playing)}>
                <Icon name={playing ? 'pauseCircle' : 'play'} size={36} tone="accent" />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('bestCut.undoEdit')} accessibilityHint={t('bestCut.restore')}
                style={styles.undo} onPress={() => { setPlaying(false); onUndo(); }}>
                <Icon name="undo" tone="accent" />
                <Text style={{ flexShrink: 1 }} variant="bodyStrong">{compact ? t('editor.undo') : t('bestCut.undoEdit')}</Text>
            </Pressable>
        </View>
        <ScrollView style={{ flex: 1, minHeight: 60 }} contentContainerStyle={{ gap: 8 }}>
            {details}
            <PreviewPosition store={store} fps={after.fps} total={framesIn(after)} />
            <Button variant="tertiary" label={t('bestCut.replay')} onPress={() => { store.set(0); setPlaying(true); }} />
            <Text variant="bodyStrong">{t('editorParity.aiEditApplied')}</Text>
            <Button variant="secondary" label={t('editorParity.reviewAiEdit')} onPress={() => show()} />
            <Button variant="tertiary" label={t('bestCut.backEditor')} onPress={onBack} />
        </ScrollView>
    <Modal visible={open} onRequestClose={closeReview} animationType={modalAnimationType(reducedMotion, 'slide')}>
        <ScrollView style={styles.screen} contentContainerStyle={[styles.modal, modalSafePadding(insets, 24)]}>
            <View style={styles.modalHeader}><Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.closeAiEditReview')} onPress={closeReview} style={styles.close}><Icon name="close" size={24} tint={colors.text} /></Pressable><Text variant="title3">{t('editorParity.aiEditReview')}</Text><View style={styles.close} /></View>
            {details}
            <Button variant="secondary" label={t('editorParity.createAnotherAiEdit')} onPress={() => { setPlaying(false); onCreateAnother(); }} />
            <View style={styles.tabs}>{(['before', 'after'] as const).map(v => <Chip key={v} label={t(v === 'before' ? 'bestCut.before' : 'bestCut.afterView')} selected={v === view} onPress={() => { setView(v); setPlaying(false); store.set(0); }} />)}</View>
            <View style={styles.preview}><BestCutCanvas aspect={timeline.aspect}><PlaybackPreview frameStore={store} timeline={timeline} api={api} playing={playing} localMediaUris={uris} /></BestCutCanvas></View>
            <PlaybackTransport frameStore={store} total={total} fps={timeline.fps} playing={playing} onSeek={store.set} onPlaying={setPlaying} />
            {plan ? <View style={styles.summary}><Text variant="bodyStrong">{t('bestCut.changed')}</Text><Text tone="secondary">{t('bestCut.summary', { pauses: plan.removedPauses, retakes: plan.removedRetakes, matched: plan.matchedLines })}</Text><Text variant="caption" tone="secondary">{plan.droppedClips === 1 ? t('bestCut.droppedOne') : t('bestCut.dropped', { n: plan.droppedClips })}</Text></View> : null}
            {plan?.ranges.map((range, index) => <Pressable key={`${range.mediaId}-${range.start}`} accessibilityRole="button" accessibilityLabel={t('editorParity.reviewSection', { n: index + 1 })} onPress={() => { setView('after'); setPlaying(false); store.set(range.start); }} style={styles.section}>
                <View style={styles.sectionNumber}><Text variant="caption" tone="accent">{index + 1}</Text></View><View style={styles.sectionCopy}><Text variant="bodyStrong">{t('editorParity.section', { n: index + 1 })}</Text><Text numberOfLines={3} tone="secondary">{range.label}</Text><Text variant="caption" tone="secondary">{(range.from / plan.fps).toFixed(2)}–{(range.to / plan.fps).toFixed(2)}</Text></View><Icon name="play" size={20} tint={colors.accent} />
            </Pressable>)}
            {!!plan?.missingLines.length && <Text>{t('bestCut.missing', { lines: plan.missingLines.join(', ') })}</Text>}
            <Text variant="bodyStrong">{t('editorParity.tryDifferentCut')}</Text>
            <View style={styles.redoGrid}>
                <Button variant="secondary" label={t('editorParity.shorter')} onPress={() => { setOpen(false); onCreateAnother('Shorten this cut and keep only the strongest moments.'); }} />
                <Button variant="secondary" label={t('editorParity.longer')} onPress={() => { setOpen(false); onCreateAnother('Keep more context and lengthen this cut.'); }} />
                <Button variant="secondary" label={t('editorParity.moreVisual')} onPress={() => { setOpen(false); onCreateAnother('Prioritise visually strong moments and reactions.'); }} />
                <Button variant="secondary" label={t('editorParity.lessExpressive')} onPress={() => { setOpen(false); onCreateAnother('Use a calmer, less expressive edit.'); }} />
            </View>
            <Button label={t('editorParity.keepThisCut')} onPress={closeReview} />
        </ScrollView></Modal></View>;
}

const styles = StyleSheet.create({
    undo: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.accentSoft, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
    screen: { backgroundColor: colors.background },
    modal: { gap: 16 },
    modalHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    tabs: { flexDirection: 'row', gap: 8 },
    preview: { height: 320, overflow: 'hidden', borderRadius: 22, backgroundColor: '#050506' },
    summary: { gap: 6, padding: 16, borderRadius: 18, backgroundColor: colors.surface },
    section: { minHeight: 92, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    sectionNumber: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.accentSoft },
    sectionCopy: { flex: 1, gap: 4 },
    redoGrid: { gap: 8 },
});
