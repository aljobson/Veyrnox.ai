import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { usePathname, router } from 'expo-router';
import { onCelebrate, onCancelWinsCelebrations, onReadyFailure, type CelebrationEvent } from '../lib/veyMotion';
import { subscribeCacheUser } from '../lib/appCache';
import { playSuccess } from '../lib/haptics';
import { t } from '../lib/i18n';
import { ds, tokensForScheme } from '../theme';
import { Text, useAppearance, themedStyles, useThemedStyles } from './ui';
import { useReducedMotion } from './ui/useReducedMotion';
import { VeyCharacter } from './VeyCharacter';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { useKeyboardHeight } from '../lib/useKeyboardHeight';
import { READY_MOTION_MS, ReadyCard } from './ReadyCard';
import { MomentCard } from './MomentCard';
import type { ApiClient } from '../lib/api';

// The routine Ready toast sits just above the tab bar (49 pt), clear of every screen's title.
const TOAST_ABOVE_TAB_BAR = 49 + ds.space.md;
// The mascot's centre, measured down from the top of the Ready card.
const READY_MASCOT_OFFSET = 44;

// Owner, 2026-10-30: 2.6 s felt too fast; the celebration holds for 5 s (tap to dismiss early).
export const CELEBRATION_MS = 5000;
export const CLAP_MS = 1000;
// Owner, 2026-10-30: the confetti bursts from the mascot like an explosion. Every piece leaves the centre at its own
// angle and speed, decelerates by BURST_END, then tumbles down past the bottom edge. Values are seeded, so tests and
// screenshots are stable.
export const CONFETTI_COUNT = 120;
export const BURST_END = 0.12;
export const BATCH_FALLBACK_MS = 5000;
const seeded = (i: number, salt: number) => {
    const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
};
const PIECES = Array.from({ length: CONFETTI_COUNT }, (_, i) => {
    const angle = seeded(i, 1) * Math.PI * 2;
    const speed = 0.35 + seeded(i, 2) * 0.65; // share of the screen's half-diagonal
    const size = 4 + Math.round(seeded(i, 3) * 8);
    return {
        dx: Math.cos(angle) * speed,
        dy: Math.sin(angle) * speed - 0.25, // the blast throws pieces upward a little
        delay: seeded(i, 4) * 0.03, // a ragged edge to the blast, never a neat ring
        spin: (seeded(i, 5) < 0.5 ? -1 : 1) * (360 + Math.round(seeded(i, 6) * 1080)),
        drift: (seeded(i, 7) - 0.5) * 0.3,
        width: size,
        height: seeded(i, 8) < 0.35 ? size : Math.round(size * 1.8),
        round: seeded(i, 9) < 0.3,
    };
});
// One visible moment can acknowledge several jobs while keeping every job's callbacks.
function joinMoment(target: CelebrationEvent, next: CelebrationEvent, shown: boolean) {
    const done = target.onDone;
    target.onDone = () => { done(); next.onDone(); };
    if (shown) next.onShown();
    else {
        const acknowledge = target.onShown;
        target.onShown = () => { acknowledge(); next.onShown(); };
    }
    if ('ready' in target && 'ready' in next && target.ready && next.ready) {
        const credits = [target.ready.credits, next.ready.credits];
        target.ready = {
            ...target.ready,
            count: Math.max(target.ready.count ?? 1, next.ready.count ?? 1),
            credits: credits.every(Number.isFinite) ? Number(credits[0]) + Number(credits[1]) : null,
        };
    }
}
export function CelebrationHost({ api }: { api?: Pick<ApiClient, 'getBalance'> } = {}) {
    const [event, setEvent] = useState<CelebrationEvent | null>(null);
    const [motion, setMotion] = useState(false);
    const [queued, setQueued] = useState(0);
    // Where the Ready card sits on screen, so its confetti bursts from the card rather than from a point the card's own
    // small box would place below the screen.
    // Measured once per Ready card and then held, so a later change in the card's height cannot move a burst in flight.
    const [cardTop, setCardTop] = useState<{ jobId: string; top: number } | null>(null);
    const active = useRef<CelebrationEvent | null>(null);
    const queue = useRef<CelebrationEvent[]>([]);
    const acknowledged = useRef<CelebrationEvent | null>(null);
    const batches = useRef(new Map<string, { events: CelebrationEvent[]; terminal: Set<string | number>; count: number; receiptKnown: boolean; timer?: ReturnType<typeof setTimeout> }>());
    const reduced = useReducedMotion();
    const insets = useOptionalSafeAreaInsets();
    // A person who types a prompt and presses Create still has the keyboard up when the result lands.
    const keyboard = useKeyboardHeight();
    const styles = useThemedStyles(sheets);
    const pathname = usePathname();
    const previousPath = useRef(pathname);
    const skipNextRouteDismiss = useRef(false);
    const dismiss = useCallback(() => {
        const old = active.current;
        active.current = queue.current.shift() ?? null;
        setQueued(queue.current.length);
        setEvent(active.current);
        setMotion(Boolean(active.current));
        old?.onDone();
    }, []);
    const clear = useCallback(() => {
        const held = [...batches.current.values()].flatMap(batch => {
            if (batch.timer) clearTimeout(batch.timer);
            return batch.events;
        });
        const all = [active.current, ...queue.current, ...held];
        active.current = null;
        queue.current = [];
        batches.current.clear();
        setEvent(null);
        setQueued(0);
        all.forEach((item) => item?.onDone());
    }, []);
    const act = useCallback(() => {
        skipNextRouteDismiss.current = true;
        setTimeout(() => { skipNextRouteDismiss.current = false; }, 2000);
        dismiss();
    }, [dismiss]);
    useEffect(() => {
        const present = (next: CelebrationEvent) => {
            const current = active.current;
            const sameBatch = current && current.kind === 'success' && next.kind === 'success'
                && current.ready?.momentId && current.ready.momentId === next.ready?.momentId;
            if (sameBatch) {
                joinMoment(current, next, acknowledged.current === current);
            } else if (current?.kind === 'success' && next.kind !== 'success' && next.kind !== 'moment' && acknowledged.current !== current) {
                // A milestone arriving in the same batch replaces the routine notice.
                joinMoment(next, current, false);
                active.current = next;
                setEvent(next);
            } else if (current) { queue.current.push(next); setQueued(queue.current.length); }
            else {
                active.current = next;
                setEvent(next);
                setMotion(true);
            }
        };
        const flushBatch = (id: string) => {
            const batch = batches.current.get(id);
            if (!batch) return;
            if (batch.timer) clearTimeout(batch.timer);
            batches.current.delete(id);
            if (!batch.events.length) return;
            const merged = batch.events.find(member => member.kind !== 'success') ?? batch.events[0];
            const ready = 'ready' in merged ? merged.ready : undefined;
            batch.events.filter(member => member !== merged).forEach((member) => joinMoment(merged, member, false));
            if (ready && 'ready' in merged) merged.ready = { ...merged.ready ?? ready, count: batch.events.length, ...(batch.receiptKnown ? {} : { credits: null }) };
            present(merged);
        };
        const finishBatch = (id: string, count: number, key: string | number, next?: CelebrationEvent, receiptKnown = true) => {
            const batch = batches.current.get(id) ?? { events: [], terminal: new Set<string | number>(), count, receiptKnown: true };
            batch.count = Math.max(batch.count, count);
            batch.receiptKnown = batch.receiptKnown && receiptKnown;
            batch.terminal.add(key);
            if (next) batch.events.push(next);
            batches.current.set(id, batch);
            if (batch.terminal.size >= batch.count) { flushBatch(id); return; }
            if (batch.timer) clearTimeout(batch.timer);
            batch.timer = setTimeout(() => flushBatch(id), BATCH_FALLBACK_MS);
        };
        const off = onCelebrate((next) => {
            if ('ready' in next && next.ready?.momentId && (next.ready.count ?? 1) > 1) {
                finishBatch(next.ready.momentId, next.ready.count ?? 1, next.ready.index ?? next.ready.jobId, next);
                return;
            }
            present(next);
        });
        const offFailures = onReadyFailure(failure => finishBatch(failure.momentId, failure.count, failure.index ?? failure.jobId, undefined, failure.receiptKnown));
        const offWins = onCancelWinsCelebrations(() => {
            const removed = queue.current.filter(item => item.kind === 'winsMilestone');
            queue.current = queue.current.filter(item => item.kind !== 'winsMilestone');
            if (active.current?.kind === 'winsMilestone') {
                removed.push(active.current);
                active.current = queue.current.shift() ?? null;
                setQueued(queue.current.length);
                setEvent(active.current);
                setMotion(Boolean(active.current));
            }
            removed.forEach(item => item.onDone());
        });
        const offUser = subscribeCacheUser(clear);
        return () => {
            off();
            offFailures();
            offUser();
            offWins();
            clear();
        };
    }, [clear]);
    useEffect(() => {
        if (previousPath.current !== pathname) {
            if (skipNextRouteDismiss.current) skipNextRouteDismiss.current = false;
            else dismiss();
        }
        previousPath.current = pathname;
    }, [pathname, dismiss]);
    const acknowledge = useCallback(() => {
        if (!event || active.current !== event || acknowledged.current === event) return;
        acknowledged.current = event;
        event.onShown();
        AccessibilityInfo.announceForAccessibility(event.kind === 'moment' ? event.title : t(event.kind === 'success' ? 'library.status.ready' : event.kind === 'winsMilestone' ? `wins.${event.milestone}` : `appearance.${event.kind}`));
        void playSuccess();
    }, [event]);
    useEffect(() => {
        if (!event || event.kind === 'winsMilestone') return;
        setMotion(!reduced);
        if (reduced) return;
        const finish = setTimeout(() => setMotion(false), READY_MOTION_MS);
        return () => clearTimeout(finish);
    }, [event, reduced]);
    useEffect(() => { if (event) acknowledge(); }, [event, acknowledge]);
    if (!event) return null;
    const toast = event.kind === 'moment' ? event.id : event.kind === 'success' && event.ready ? event.ready.jobId : null;
    if (toast) return (
        <>
            {motion && cardTop?.jobId === toast ? (
                <View pointerEvents="none" style={styles.confettiLayer}>
                    <Confetti key={toast} durationMs={READY_MOTION_MS} originTop={cardTop.top + READY_MASCOT_OFFSET} />
                </View>
            ) : null}
            <View
                pointerEvents="box-none"
                style={[styles.success, { bottom: Math.max(insets.bottom + TOAST_ABOVE_TAB_BAR, keyboard > 0 ? keyboard + ds.space.md : 0) }]}
                onLayout={(e) => {
                    const { y } = e.nativeEvent.layout;
                    setCardTop((held) => (held?.jobId === toast ? held : { jobId: toast, top: y }));
                }}
            >
                {event.kind === 'moment' ? <MomentCard key={event.id} title={event.title} motion={motion} onDismiss={dismiss} />
                    : 'ready' in event && event.ready ? <ReadyCard api={api} ready={event.ready} queued={queued} motion={motion} onDismiss={dismiss} onAction={act} /> : null}
            </View>
        </>
    );
    if (event.kind === 'winsMilestone') return (
        <Modal transparent visible animationType="none" onRequestClose={dismiss} onShow={acknowledge}>
            <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={dismiss}>
                {!reduced ? <Confetti key={event.milestone} /> : null}
                <View style={styles.message}>
                    <VeyCharacter width={180} mood="cheer" />
                    <Text variant="title2" accessibilityRole="header" style={styles.title}>{t(`wins.${event.milestone}`)}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('wins.see')} style={styles.winsButton} onPress={() => { dismiss(); router.push('/wins' as never); }}>
                        <Text>{t('wins.see')}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('wins.close')} style={styles.winsButton} onPress={dismiss}>
                        <Text>{t('wins.close')}</Text>
                    </Pressable>
                </View>
            </View>
        </Modal>
    );
    if (event.kind === 'moment') return null;
    return (
        <Modal transparent visible animationType="none" onRequestClose={dismiss} onShow={acknowledge}>
            <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={dismiss}>
                {motion ? <Confetti key={event.kind} durationMs={READY_MOTION_MS} /> : null}
                {event.ready ? <ReadyCard api={api} modal ready={event.ready} queued={queued} motion={motion} onDismiss={dismiss} onAction={act} /> : <Pressable style={styles.message} accessibilityRole="button" accessibilityLabel={t('appearance.dismissCelebration')} onPress={dismiss}>
                    <VeyCharacter width={180} mood={motion ? 'clap' : 'cheer'} still={!motion} />
                    <Text variant="title2" accessibilityRole="header" style={styles.title}>{t(`appearance.${event.kind}`)}</Text>
                </Pressable>}
            </View>
        </Modal>
    );
}
// originTop places the burst in the layer's own coordinates (points from its top); otherwise originY is a share of the
// window height.
export const Confetti = memo(function Confetti({ durationMs = CELEBRATION_MS, pieceCount = CONFETTI_COUNT, originY = 0.42, originTop }: { durationMs?: number; pieceCount?: number; originY?: number; originTop?: number }) {
    const { width, height } = useWindowDimensions();
    const { settings, scheme } = useAppearance();
    const p = tokensForScheme(scheme, settings);
    const palette = [p.accent, p.accentSubtle, p.warning, p.iris, p.rose];
    const [progress] = useState(() => new Animated.Value(0));
    useEffect(() => {
        // One native clock keeps the last launch, final fade and host dismissal aligned.
        const animation = Animated.timing(progress, { toValue: 1, duration: durationMs, easing: Easing.linear, useNativeDriver: true });
        animation.start();
        return () => animation.stop();
    }, [progress, durationMs]);
    const reach = Math.hypot(width, height) / 2;
    const fadeStart = (durationMs - Math.min(600, durationMs / 3)) / durationMs;
    return (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
            {PIECES.slice(0, pieceCount).map((piece, i) => {
                const start = piece.delay;
                const burst = start + BURST_END;
                const bx = piece.dx * reach;
                const by = piece.dy * reach;
                return (
                    <Animated.View
                        key={i}
                        testID="confetti-piece"
                        style={[
                            confetti.piece,
                            {
                                left: width / 2 - piece.width / 2,
                                top: originTop ?? height * originY,
                                width: piece.width,
                                height: piece.height,
                                borderRadius: piece.round ? piece.width / 2 : 2,
                                backgroundColor: palette[i % palette.length],
                                opacity: progress.interpolate({ inputRange: [0, fadeStart, 1], outputRange: [1, 1, 0] }),
                                transform: [
                                    {
                                        translateX: progress.interpolate({
                                            inputRange: [start, start + BURST_END * 0.35, burst, 1],
                                            outputRange: [0, bx * 0.75, bx, bx + piece.drift * width],
                                            extrapolate: 'clamp',
                                        }),
                                    },
                                    {
                                        translateY: progress.interpolate({
                                            inputRange: [start, start + BURST_END * 0.35, burst, (burst + 1) / 2, 1],
                                            outputRange: [0, by * 0.75, by, by + height * 0.35, height * 1.2],
                                            extrapolate: 'clamp',
                                        }),
                                    },
                                    { rotate: progress.interpolate({ inputRange: [start, 1], outputRange: ['0deg', `${piece.spin}deg`], extrapolate: 'clamp' }) },
                                    { scale: progress.interpolate({ inputRange: [start, start + BURST_END * 0.35, 1], outputRange: [0.3, 1.15, 0.9], extrapolate: 'clamp' }) },
                                ],
                            },
                        ]}
                    />
                );
            })}
        </View>
    );
});
const confetti = StyleSheet.create({ piece: { position: 'absolute' } });
const sheets = themedStyles((p) => ({
    success: { position: 'absolute', alignSelf: 'center', width: '100%', paddingHorizontal: ds.space.gutter, zIndex: 100 },
    confettiLayer: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 101 },
    overlay: { flex: 1, backgroundColor: p.scrim, alignItems: 'center', justifyContent: 'center' },
    message: { alignItems: 'center', gap: ds.space.lg, padding: ds.space.xxl, borderRadius: ds.radius.xl, backgroundColor: p.bgElevated1, margin: ds.space.gutter },
    winsButton: { minHeight: 44, minWidth: 160, justifyContent: 'center', alignItems: 'center', padding: ds.space.md, borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle },
    title: { textAlign: 'center' },
}));
