import { useEffect } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet, View } from 'react-native';

// A finished video playing silently over its poster. Mounted only while its tile is on screen, so a long Library holds
// a handful of players. Sound is off and mixes, so it never stops a song that is playing.
export function LibraryVideoPreview({ url }: { url: string }) {
    const player = useVideoPlayer(url, p => { p.muted = true; p.loop = true; p.audioMixingMode = 'mixWithOthers'; });
    useEffect(() => { player.play(); }, [player]);
    return <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="library-video-preview" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <VideoView player={player} nativeControls={false} contentFit="cover" style={StyleSheet.absoluteFill} />
    </View>;
}
