import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { config } from '../lib/config';

type Preview = { id: 'image' | 'video' | 'music-video' | 'song' | 'dj' | 'edit-video' | 'edit-music'; label: string; name: string };
const PREVIEWS: readonly Preview[] = [
    { id: 'video', label: 'Make a video', name: 'viral-modern-montage' },
    { id: 'image', label: 'Make an image', name: 'viral-flash-comic' },
    { id: 'music-video', label: 'Make an AI music video', name: 'viral-rap-takeover' },
    { id: 'song', label: 'Make a song', name: 'viral-monster-disco-party' },
    { id: 'dj', label: 'DJ playing', name: 'creator-community-nightlife-dj-set' },
    { id: 'edit-video', label: 'Edit a video', name: 'creator-edit-the-sky' },
    { id: 'edit-music', label: 'Edit Music', name: 'creator-community-music-video-duo' },
];
export const GOAL_PREVIEW_CYCLE_MS = 5000;

export function goalPreviewMedia(preview: Preview = PREVIEWS[0], base: string = config.apiBase) {
    return {
        video: `${base}/showcase/${preview.name}.mp4`,
        poster: `${base}/showcase/${preview.name}.jpg`,
    };
}

function PreviewVideo({ preview, paused }: { preview: Preview; paused: boolean }) {
    const media = goalPreviewMedia(preview);
    const [videoReady, setVideoReady] = useState(false);
    const player = useVideoPlayer(media.video, instance => {
        instance.loop = true;
        instance.muted = true;
    });

    useEffect(() => {
        if (paused) player.pause();
        else player.play();
    }, [paused, player]);

    return <>
        <Image source={{ uri: media.poster }} contentFit="cover" style={StyleSheet.absoluteFill} />
        <VideoView player={player} nativeControls={false} contentFit="cover" style={[StyleSheet.absoluteFill, !videoReady && styles.hidden]}
            onFirstFrameRender={() => setVideoReady(true)} />
    </>;
}

export function GoalPreviewStage() {
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    const preview = PREVIEWS[index];

    useEffect(() => {
        if (paused) return;
        const timer = setTimeout(() => setIndex(current => (current + 1) % PREVIEWS.length), GOAL_PREVIEW_CYCLE_MS);
        return () => clearTimeout(timer);
    }, [index, paused]);

    return (
        <View testID="goal-preview-stage" style={styles.stage}>
            <PreviewVideo key={preview.id} preview={preview} paused={paused} />
            <View style={styles.caption}><Text style={styles.captionText}>{preview.label}</Text></View>
            <View style={styles.dots} accessibilityLabel={`${index + 1} of ${PREVIEWS.length}`}>
                {PREVIEWS.map((item, dot) => <View key={item.id} style={[styles.dot, dot === index && styles.dotOn]} />)}
            </View>
            <Pressable testID="goal-preview-pause" accessibilityRole="button" accessibilityLabel={paused ? 'Play preview' : 'Pause preview'}
                onPress={() => setPaused(value => !value)} style={styles.pause}>
                <Text style={styles.pauseText}>{paused ? '▶' : 'Ⅱ'}</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    stage: { height: 258, borderRadius: 27, overflow: 'hidden', backgroundColor: '#d9dcdf' },
    hidden: { opacity: 0 },
    caption: { position: 'absolute', left: 16, bottom: 16, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, backgroundColor: 'rgba(15,15,15,0.62)' },
    captionText: { color: '#ffffff', fontSize: 17, lineHeight: 21, fontWeight: '700' },
    dots: { position: 'absolute', right: 16, bottom: 22, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(15,15,15,0.48)' },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.48)' },
    dotOn: { width: 16, backgroundColor: '#ffffff' },
    pause: { position: 'absolute', top: 14, right: 14, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15,15,15,0.58)' },
    pauseText: { color: '#ffffff', fontSize: 17, fontWeight: '800' },
});
