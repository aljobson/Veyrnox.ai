import { useEffect, useState } from 'react';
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

// The same showcase clips the web first-run question plays (app/veyrnox/_components/FirstRunQuestion.js).
// They stream from the site, so the app download does not grow.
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

// Decorative: a muted, looping clip of what each goal makes, rotating through the goals. Reduced motion keeps the
// still poster of the video goal and does not rotate. Screen readers skip the media, but can reach the pause control.
export function GoalPreviewStage() {
    const styles = useThemedStyles(sheets);
    const reduceMotion = useReducedMotion();
    const [goal, setGoal] = useState<PreviewGoal>('video');
    const [paused, setPaused] = useState(false);
    const media = goalPreviewMedia(goal);
    const player = useVideoPlayer(null, (p) => { p.muted = true; p.loop = true; });

    useEffect(() => {
        if (reduceMotion || paused) return;
        const timer = setInterval(() => setGoal(nextPreviewGoal), GOAL_PREVIEW_CYCLE_MS);
        return () => clearInterval(timer);
    }, [reduceMotion, paused]);

    useEffect(() => {
        if (reduceMotion || paused) { player.pause(); return; }
        let live = true;
        // A clip that cannot load leaves the poster underneath on screen.
        player.replaceAsync(media.video).then(() => { if (live) player.play(); }).catch(() => {});
        return () => { live = false; };
    }, [media.video, player, reduceMotion, paused]);

    return <View testID="goal-preview-stage" style={styles.stage}>
        <View testID="goal-preview-media" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Image source={{ uri: media.poster }} contentFit="cover" style={StyleSheet.absoluteFill} />
            {reduceMotion ? null : <VideoView player={player} nativeControls={false} contentFit="cover" style={StyleSheet.absoluteFill} />}
            <View style={styles.caption}><Text variant="caption" style={styles.captionText}>{CAPTION[goal]()}</Text></View>
        </View>
        {reduceMotion ? null : <Pressable testID="goal-preview-pause" accessibilityRole="button"
            accessibilityLabel={t(paused ? 'oddlings.puppet.play' : 'oddlings.puppet.pause')}
            accessibilityState={{ selected: paused }} onPress={() => setPaused(value => !value)}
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
