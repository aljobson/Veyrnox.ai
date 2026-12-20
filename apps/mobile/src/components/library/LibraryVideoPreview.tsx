import { useEffect, useRef, useState } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet, View } from 'react-native';

// A finished video playing silently over its poster. Mounted only while its tile is on screen, so a long Library holds
// a handful of players. Kept transparent until the first video frame actually renders so AVPlayer never paints a solid black box over the poster.
export function LibraryVideoPreview({ url, startTime, onAvailability }: { onAvailability?: (ok: boolean) => void; url: string; startTime?: number }) {
    const notify = useRef(onAvailability);
    notify.current = onAvailability;
    const [frameReady, setFrameReady] = useState(false);
    const player = useVideoPlayer(url, p => {
        p.muted = true;
        p.loop = true;
        p.audioMixingMode = 'mixWithOthers';
        if (startTime && startTime > 0) p.currentTime = startTime;
    });
    useEffect(() => {
        setFrameReady(false);
        const sub = player.addListener?.('statusChange', event => { if (event.status === 'error') { setFrameReady(false); notify.current?.(false); } });
        if (startTime && startTime > 0) player.currentTime = startTime;
        player.play();
        return () => sub?.remove?.();
    }, [player, url, startTime]);
    return <View style={[StyleSheet.absoluteFill, !frameReady && styles.hidden]} pointerEvents="none" testID="library-video-preview" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <VideoView player={player} nativeControls={false} contentFit="cover" onFirstFrameRender={() => { setFrameReady(true); notify.current?.(true); }} style={StyleSheet.absoluteFill} />
    </View>;
}

const styles = StyleSheet.create({
    hidden: { opacity: 0 },
});
