import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { OneQuestionChoice } from '../lib/firstProfile';
import { config } from '../lib/config';
import { t } from '../lib/i18n';
import { touchTarget } from '../lib/a11y';
import { ds } from '../theme';
import { Icon, Text, themedStyles, useThemedStyles } from './ui';
import { useReducedMotion } from './ui/useReducedMotion';

type PreviewGoal = OneQuestionChoice;

// Owner-accepted first-run showcase. Do not remap these clips or change ORDER without explicit owner approval.
// They match the web question (app/veyrnox/_components/FirstRunQuestion.js) and stream from the site, so the app
// download does not grow.
const CLIPS: Record<PreviewGoal, string> = {
    image: 'viral-flash-comic',
    video: 'viral-modern-montage',
    audio: 'creator-community-nightlife-dj-set',
    'edit-video': 'creator-edit-the-sky',
    'edit-music': 'creator-community-music-video-duo',
};
const CAPTION: Record<PreviewGoal, () => string> = {
    video: () => t('create.firstGoal.video'), image: () => t('create.firstGoal.image'), audio: () => t('create.firstGoal.audio'),
    'edit-video': () => t('create.firstGoal.editVideo'), 'edit-music': () => t('create.firstGoal.editMusic'),
};
const ORDER: readonly PreviewGoal[] = ['video', 'image', 'audio', 'edit-video', 'edit-music'];
export const GOAL_PREVIEW_CYCLE_MS = 5000;

export function goalPreviewMedia(goal: PreviewGoal, base: string = config.apiBase): { video: string; poster: string } {
    return { video: `${base}/showcase/${CLIPS[goal]}.mp4`, poster: `${base}/showcase/${CLIPS[goal]}.jpg` };
}

export function nextPreviewGoal(goal: PreviewGoal): PreviewGoal {
    return ORDER[(ORDER.indexOf(goal) + 1) % ORDER.length];
}

function GoalClip({ goal, paused, onShown, onFailed }: {
    goal: PreviewGoal; paused: boolean; onShown: (goal: PreviewGoal) => void; onFailed: (goal: PreviewGoal) => void;
}) {
    const player = useVideoPlayer(goalPreviewMedia(goal).video, p => { p.muted = true; p.loop = true; });
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const fail = () => { setFailed(true); onFailed(goal); };
        const subscription = player.addListener('statusChange', ({ status }) => {
            if (status === 'error') fail();
        });
        if (player.status === 'error') fail();
        return () => subscription.remove();
    }, [goal, onFailed, player]);

    useEffect(() => {
        if (paused) player.pause();
        else player.play();
    }, [paused, player]);

    return failed ? null : <VideoView player={player} nativeControls={false} contentFit="cover"
        style={StyleSheet.absoluteFill} onFirstFrameRender={() => onShown(goal)} />;
}

// Decorative: a muted, looping clip of what each goal makes, rotating through the goals. Reduced motion keeps the
// still poster of the video goal and does not rotate. Screen readers skip the media, but can reach the pause control.
export function GoalPreviewStage() {
    const styles = useThemedStyles(sheets);
    const reduceMotion = useReducedMotion();
    const [{ shown, next }, setPreview] = useState<{ shown: PreviewGoal; next: PreviewGoal | null }>({ shown: 'video', next: null });
    const [paused, setPaused] = useState(false);
    const goal = reduceMotion ? 'video' : shown;
    const media = goalPreviewMedia(goal);
    const commit = useCallback((goal: PreviewGoal) => {
        setPreview(current => current.next === goal ? { shown: goal, next: null } : current);
    }, []);

    useEffect(() => {
        if (reduceMotion || paused || next !== null) return;
        const timer = setTimeout(() => setPreview({ shown, next: nextPreviewGoal(shown) }), GOAL_PREVIEW_CYCLE_MS);
        return () => clearTimeout(timer);
    }, [reduceMotion, paused, shown, next]);

    return <View testID="goal-preview-stage" style={styles.stage}>
        <View testID="goal-preview-media" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Image source={{ uri: media.poster }} contentFit="cover" style={StyleSheet.absoluteFill} />
            {reduceMotion ? null : (next === null ? [shown] : [shown, next]).map(clip =>
                <GoalClip key={clip} goal={clip} paused={paused} onShown={commit} onFailed={commit} />)}
            <View style={styles.caption}><Text variant="caption" style={styles.captionText}>{CAPTION[goal]()}</Text></View>
        </View>
        {reduceMotion ? null : <Pressable testID="goal-preview-pause" accessibilityRole="button"
            accessibilityLabel={t(paused ? 'oddlings.puppet.play' : 'oddlings.puppet.pause')}
            onPress={() => setPaused(value => !value)}
            style={[touchTarget, styles.pause]}>
            <Icon name={paused ? 'play' : 'pauseCircle'} tint={styles.captionText.color} />
        </Pressable>}
    </View>;
}

const sheets = themedStyles(p => ({
    stage: { height: 220, borderRadius: ds.radius.lg, overflow: 'hidden', backgroundColor: p.bgElevated1 },
    pause: { position: 'absolute', top: ds.space.md, end: ds.space.md, alignItems: 'center', borderRadius: ds.radius.md, backgroundColor: p.scrim },
    caption: { position: 'absolute', left: ds.space.md, bottom: ds.space.md, paddingHorizontal: ds.space.sm, paddingVertical: ds.space.xs, borderRadius: ds.radius.pill, backgroundColor: p.scrim },
    captionText: { color: p.onMedia, fontWeight: '700' },
}));
