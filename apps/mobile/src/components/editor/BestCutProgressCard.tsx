import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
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

export function BestCutProgressCard({
    progress, timeline, api, frameStore, localMediaUris,
    notifyWhenReady, onEnableNotifications, onPauseAddNotes, onCancel,
}: Props) {
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [checkedAt, setCheckedAt] = useState<number | null>(null);
    useEffect(() => {
        const start = Date.now();
        const timer = setInterval(() => setElapsedSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
        return () => clearInterval(timer);
    }, []);

    // Speech reports stages only. The local fraction is an estimate, not server progress.
    const stage = progress.stage ? t(`editorSpeech.${progress.stage}`)
        : progress.phase === 'uploading' ? t('editorServerExport.uploading')
        : progress.phase === 'ready' ? t('bestCut.stagePreparing')
        : progress.phase === 'transcribing' ? t('bestCut.stageCreating')
        : t(`bestCut.${progress.phase}`);
    const tipIndex = Math.floor(elapsedSeconds / 6) % TIP_KEYS.length;

    return (
        <View testID="best-cut-progress-card" style={styles.card}>
            <View style={styles.ringWrap}>
                <View style={styles.ringTrack} />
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
                        <ActivityIndicator testID="best-cut-spinner" size="large" color={colors.accent} />
                    </View>
                </View>
            </View>

            <View style={styles.stageBlock}>
                <Text testID="best-cut-progress-stage" variant="title2" style={styles.stageTitle}>{stage}</Text>
                <Text testID="best-cut-progress-elapsed" variant="caption" tone="secondary" style={styles.elapsedText}>
                    {t('bestCut.elapsed', { time: formatElapsed(elapsedSeconds) })}
                </Text>
                {elapsedSeconds >= 45 ? <>
                    <Text accessibilityLiveRegion="polite" variant="caption" tone="secondary" style={styles.detailText}>
                        {t('bestCut.stillWorking')}
                    </Text>
                    <Button variant="secondary" label={t('editorSpeech.checkStatus')} onPress={() => {
                        progress.checkStatus?.();
                        setCheckedAt(elapsedSeconds);
                    }} />
                    {checkedAt !== null && elapsedSeconds - checkedAt < 3 ?
                        <Text accessibilityLiveRegion="polite" variant="caption">{stage} · {formatElapsed(elapsedSeconds)}</Text> : null}
                </> : null}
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
