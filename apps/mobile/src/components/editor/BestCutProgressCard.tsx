import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text } from '../ui';
import { studioColors as colors } from '../../theme';
import type { ApiClient } from '../../lib/api';
import type { BestCutProgress } from '../../lib/bestCutFlow';
import type { Timeline } from '../../lib/nativeEditorModel';
import { t } from '../../lib/i18n';
import { PlaybackPreview } from './EditorPlayback';
import type { FrameStore } from './editorFrameStore';

const RING_SIZE = 212;
const RING_STROKE = 8;
const INNER_SIZE = RING_SIZE - RING_STROKE * 2;
const TIP_KEYS = ['bestCut.tip1', 'bestCut.tip2', 'bestCut.tip3', 'bestCut.tip4'] as const;

type Props = {
    progress: BestCutProgress;
    timeline?: Timeline;
    api: ApiClient;
    frameStore: FrameStore;
    localMediaUris: Record<string, string>;
    notifyWhenReady: boolean;
    onEnableNotifications(): void;
    onPauseAddNotes(): void;
    onCancel(): void;
};

function formatElapsed(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds));
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function bestCutRingAngles(fraction: number): { rightDegrees: number; leftDegrees: number } {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
    return {
        rightDegrees: Math.min(180, clamped * 360) - 135,
        leftDegrees: Math.max(0, clamped * 360 - 180) - 135,
    };
}

export function BestCutProgressCard({
    progress, timeline, api, frameStore, localMediaUris,
    notifyWhenReady, onEnableNotifications, onPauseAddNotes, onCancel,
}: Props) {
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [displayFraction, setDisplayFraction] = useState(() => Math.max(0, Math.min(1, progress.fraction)));
    const phaseRef = useRef(progress.phase);
    phaseRef.current = progress.phase;

    useEffect(() => {
        const next = Math.max(0, Math.min(1, progress.fraction));
        setDisplayFraction(current => Math.max(current, next));
    }, [progress.fraction]);

    useEffect(() => {
        const timer = setInterval(() => {
            setElapsedSeconds(prev => prev + 1);
            setDisplayFraction(current => {
                // Smoothly creep during active server stages without ever claiming 100% early or stalling at 94% on ready.
                const ceiling = phaseRef.current === 'ready'
                    ? 0.10
                    : phaseRef.current === 'uploading'
                        ? 0.28
                        : phaseRef.current === 'preflight'
                            ? 0.36
                            : 0.92;
                if (current >= ceiling) return current;
                const step = Math.max(0.008, (ceiling - current) * 0.06);
                return Math.min(ceiling, current + step);
            });
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    const percent = Math.max(0, Math.min(99, Math.round(displayFraction * 100)));
    const { rightDegrees, leftDegrees } = bestCutRingAngles(displayFraction);
    const stageKey = percent >= 85
        ? 'bestCut.stageFinishing'
        : progress.phase === 'transcribing'
            ? 'bestCut.stageCreating'
            : 'bestCut.stagePreparing';
    const tipIndex = Math.floor(elapsedSeconds / 6) % TIP_KEYS.length;

    return (
        <View testID="best-cut-progress-card" style={styles.card}>
            <View style={styles.ringWrap}>
                <View style={styles.ringTrack} />
                <View style={[styles.halfClip, styles.rightClip]}>
                    <View testID="best-cut-ring-right-arc" style={[styles.halfArc, styles.rightArc, { transform: [{ rotate: `${rightDegrees}deg` }] }]} />
                </View>
                <View style={[styles.halfClip, styles.leftClip]}>
                    <View testID="best-cut-ring-left-arc" style={[styles.halfArc, styles.leftArc, { transform: [{ rotate: `${leftDegrees}deg` }] }]} />
                </View>
                <View style={styles.innerCircle}>
                    {timeline?.video.length ? (
                        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                            <PlaybackPreview
                                frameStore={frameStore}
                                timeline={timeline}
                                api={api}
                                playing={false}
                                localMediaUris={localMediaUris}
                                staticPreview
                                compositionFrame={false}
                                showApproximateBadge={false}
                            />
                        </View>
                    ) : null}
                    <View style={styles.scrim} />
                    <View style={styles.centerOverlay}>
                        <Icon name="waveform" size={36} tint={colors.text} />
                        <Text testID="best-cut-progress-percent" style={styles.percentText}>{percent}%</Text>
                    </View>
                </View>
            </View>

            <View style={styles.stageBlock}>
                <Text testID="best-cut-progress-stage" variant="title2" style={styles.stageTitle}>{t(stageKey)}</Text>
                <Text testID="best-cut-progress-elapsed" variant="caption" tone="secondary" style={styles.elapsedText}>
                    {t('bestCut.elapsed', { time: formatElapsed(elapsedSeconds) })}
                </Text>
                <Text accessibilityLiveRegion="polite" variant="caption" tone="secondary" style={styles.detailText}>
                    {elapsedSeconds >= 45
                        ? t('editorSpeech.timeout')
                        : t(`bestCut.${progress.phase}`, { n: progress.index + 1, percent })}
                </Text>
            </View>

            <View style={styles.backgroundNote}>
                <Icon name="shieldCheck" size={16} tint={colors.accent} />
                <Text variant="caption" tone="accent" style={styles.backgroundNoteText}>{t('bestCut.backgroundSafe')}</Text>
            </View>

            <View testID="best-cut-progress-tip" style={styles.tipCard}>
                <View style={styles.tipHeader}>
                    <Icon name="lightbulb" size={16} tint={colors.accent} />
                    <Text variant="caption" tone="accent" style={styles.tipBadge}>{t('bestCut.tipLabel')}</Text>
                </View>
                <Text variant="caption" style={styles.tipBody}>{t(TIP_KEYS[tipIndex])}</Text>
            </View>

            <View style={styles.actions}>
                <Button
                    variant="secondary"
                    label={t(notifyWhenReady ? 'editorParity.notificationEnabled' : 'editorParity.knowWhenReady')}
                    disabled={notifyWhenReady}
                    onPress={onEnableNotifications}
                />
                <Button variant="tertiary" label={t('editorParity.pauseAddNotes')} onPress={onPauseAddNotes} />
                <Button variant="tertiary" label={t('bestCut.cancel')} onPress={onCancel} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        alignItems: 'center',
        gap: 16,
        padding: 22,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: colors.accent,
        backgroundColor: colors.surface,
    },
    ringWrap: {
        width: RING_SIZE,
        height: RING_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: colors.accent,
        shadowOpacity: 0.35,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 0 },
    },
    ringTrack: {
        position: 'absolute',
        width: RING_SIZE,
        height: RING_SIZE,
        borderRadius: RING_SIZE / 2,
        borderWidth: RING_STROKE,
        borderColor: colors.accentSoft,
    },
    halfClip: {
        position: 'absolute',
        top: 0,
        width: RING_SIZE / 2,
        height: RING_SIZE,
        overflow: 'hidden',
    },
    rightClip: { right: 0 },
    leftClip: { left: 0 },
    halfArc: {
        position: 'absolute',
        top: 0,
        width: RING_SIZE,
        height: RING_SIZE,
        borderRadius: RING_SIZE / 2,
        borderWidth: RING_STROKE,
        borderColor: 'transparent',
    },
    rightArc: {
        right: 0,
        borderTopColor: colors.accent,
        borderRightColor: colors.accent,
    },
    leftArc: {
        left: 0,
        borderBottomColor: colors.accent,
        borderLeftColor: colors.accent,
    },
    innerCircle: {
        width: INNER_SIZE,
        height: INNER_SIZE,
        borderRadius: INNER_SIZE / 2,
        overflow: 'hidden',
        backgroundColor: '#0A100D',
        alignItems: 'center',
        justifyContent: 'center',
    },
    scrim: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: 'rgba(6, 10, 8, 0.56)',
    },
    centerOverlay: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    percentText: {
        color: colors.text,
        fontSize: 40,
        lineHeight: 44,
        fontWeight: '900',
        fontVariant: ['tabular-nums'],
    },
    stageBlock: {
        alignItems: 'center',
        gap: 4,
    },
    stageTitle: {
        textAlign: 'center',
    },
    elapsedText: {
        fontVariant: ['tabular-nums'],
    },
    detailText: {
        textAlign: 'center',
    },
    backgroundNote: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 12,
    },
    backgroundNoteText: {
        textAlign: 'center',
        flexShrink: 1,
    },
    tipCard: {
        width: '100%',
        gap: 6,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.background,
    },
    tipHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    tipBadge: {
        fontWeight: '700',
    },
    tipBody: {
        color: colors.text,
    },
    actions: {
        width: '100%',
        gap: 8,
    },
});
