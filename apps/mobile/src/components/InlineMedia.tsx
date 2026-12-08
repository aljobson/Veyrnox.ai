import { rawText } from '../lib/i18n/translate';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { VideoView, useVideoPlayer, type VideoPlayer, type VideoThumbnail } from 'expo-video';
import { Image } from 'expo-image';
import { Icon, themedStyles, useThemedStyles } from './ui';
import { ds } from '../theme';
import { t } from '../lib/i18n';
import { AudioSeekBar } from './AudioSeekBar';
import { SongCover } from './library/MediaTape';
import { claimAudioFocus, releaseAudioFocus } from '../lib/audioFocus';

export function InlineMedia({ url, label, audio = false, onReady, autoplay = false }: { url: string; label: string; audio?: boolean; onReady?: () => void; autoplay?: boolean }) {
    const styles = useThemedStyles(sheets);
    const started = useRef(false);
    const autoplayConsumed = useRef(false);
    const focusId = useRef(Symbol('inline-media')).current;
    const [playing, setPlaying] = useState(false);
    const player = useVideoPlayer(url, instance => { instance.muted = true; instance.loop = false; instance.timeUpdateEventInterval = 0.5; });
    useEffect(() => {
        if (player.status === 'readyToPlay') onReady?.();
        const ready = player.addListener('statusChange', ({ status }) => {
            if (status !== 'readyToPlay') return;
            onReady?.();
            if (autoplay && !autoplayConsumed.current) {
                autoplayConsumed.current = true;
                player.play();
            }
        });
        return () => ready.remove();
    }, [autoplay, player, onReady]);
    useEffect(() => {
        if (!autoplay || autoplayConsumed.current || player.status !== 'readyToPlay') return;
        autoplayConsumed.current = true;
        player.play();
    }, [autoplay, player, player.status]);
    useEffect(() => {
        // User controls remain authoritative after the one-shot Ready-card intent is consumed.
        const playingListener = player.addListener('playingChange', ({ isPlaying }) => {
            setPlaying(isPlaying);
            if (isPlaying) claimAudioFocus(focusId, () => player.pause()); else releaseAudioFocus(focusId);
            if (isPlaying && !started.current) { started.current = true; player.muted = false; }
        });
        const state = AppState.addEventListener('change', value => { if (value !== 'active') player.pause(); });
        return () => { releaseAudioFocus(focusId); playingListener.remove(); state.remove(); };
    }, [player, focusId]);
    // A clip that fades in or out rests on a black frame before play and after the end, so a frame from
    // just inside it stands in at those two moments. Taken from this player: no second download.
    const [poster, setPoster] = useState<VideoThumbnail | null>(null);
    const [resting, setResting] = useState(true);
    useEffect(() => {
        if (audio) return;
        let live = true, asked = false;
        const take = () => {
            if (asked || player.status !== 'readyToPlay' || !(player.duration > 0)) return;
            asked = true;
            player.generateThumbnailsAsync([Math.min(POSTER_AT_S, player.duration / 2)], { maxWidth: 720, maxHeight: 720 })
                .then(frames => { if (live && frames[0]) setPoster(frames[0]); }).catch(() => undefined);
        };
        const status = player.addListener('statusChange', take);
        const ended = player.addListener('playToEnd', () => setResting(true));
        take();
        return () => { live = false; status.remove(); ended.remove(); };
    }, [player, audio]);
    useEffect(() => { if (playing) setResting(false); }, [playing]);
    useFocusEffect(useCallback(() => () => { player.pause(); }, [player]));
    // iOS 26 draws nothing for native controls on an audio-only item, so audio gets its own controls
    // on the same player. The view stays mounted (out of sight) so playback is unchanged.
    if (audio) return (
        <View style={styles.deck}>
            <View style={styles.songTile}><SongCover /></View>
            <VideoView player={player} nativeControls={false} style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" />
            <AudioControls player={player} playing={playing} label={label} />
        </View>
    );
    const view = <VideoView player={player} nativeControls={false} contentFit="contain" accessibilityLabel={rawText(label)} style={styles.media} />;
    return (
        <View style={styles.deck}>
            <View style={styles.frame}>
            {view}
            {poster && resting && !playing ? (
                <Pressable testID="inline-media-poster" accessibilityRole="button" accessibilityLabel={rawText(label)} onPress={() => { if (player.currentTime >= player.duration - 0.05) player.currentTime = 0; player.play(); }} style={styles.poster}>
                    <Image source={poster} contentFit="contain" style={styles.fill} />
                    <View style={styles.play}><Icon name="play" /></View>
                </Pressable>
            ) : null}
            </View>
            <AudioControls player={player} playing={playing} label={label} />
        </View>
    );
}
const POSTER_AT_S = 0.5;
export const MEDIA_HEIGHT = 260;
function AudioControls({ player, playing, label }: { player: VideoPlayer; playing: boolean; label: string }) {
    const styles = useThemedStyles(sheets);
    const [position, setPosition] = useState(0);
    const [duration, setDuration] = useState(0);
    useEffect(() => {
        const time = player.addListener('timeUpdate', ({ currentTime }) => { setPosition(currentTime); setDuration(player.duration); });
        const loaded = player.addListener('sourceLoad', ({ duration: length }) => setDuration(length));
        const ended = player.addListener('playToEnd', () => setPosition(player.duration));
        return () => { time.remove(); loaded.remove(); ended.remove(); };
    }, [player]);
    const seek = (to: number) => {
        const next = Math.min(Math.max(0, to), duration > 0 ? duration : 0);
        player.currentTime = next;
        setPosition(next);
    };
    const toggle = () => {
        if (playing) { player.pause(); return; }
        if (duration > 0 && player.currentTime >= duration - 0.05) seek(0);
        player.play();
    };
    return (
        <View style={styles.controls}>
            <Pressable testID="inline-audio-toggle" accessibilityRole="button" accessibilityLabel={t(playing ? 'editor.pause' : 'editor.play')} accessibilityHint={rawText(label)}
                accessibilityState={{ selected: playing }} onPress={toggle} style={styles.toggle}>
                {playing ? <View style={styles.pauseGlyph}><View style={styles.pauseBar} /><View style={styles.pauseBar} /></View> : <Icon name="play" />}
            </Pressable>
            <AudioSeekBar position={position} duration={duration} label={label} onSeek={seek} />
        </View>
    );
}
const sheets = themedStyles(p => ({
    poster: { position: 'absolute', top: 0, start: 0, end: 0, bottom: 0, borderRadius: ds.radius.md, overflow: 'hidden', backgroundColor: p.bgElevated1, alignItems: 'center', justifyContent: 'center' },
    fill: { position: 'absolute', top: 0, start: 0, end: 0, bottom: 0 },
    play: { width: 56, height: 56, borderRadius: 28, backgroundColor: p.bgElevated1, alignItems: 'center', justifyContent: 'center' },
    // One clipped box of a fixed height: the video letterboxes inside it for any aspect, so the space
    // reserved in the layout is exactly the space drawn.
    frame: { width: '100%', height: MEDIA_HEIGHT, flexShrink: 0, overflow: 'hidden', borderRadius: ds.radius.md, backgroundColor: p.bgElevated1 },
    media: { position: 'absolute', top: 0, start: 0, end: 0, bottom: 0 },
    hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
    controls: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, minHeight: 56 + ds.space.md * 2, gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.md, backgroundColor: p.bgElevated1 },
    toggle: { width: 56, height: 56, borderRadius: ds.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bgElevated2, borderWidth: 1, borderColor: p.borderStrong },
    pauseGlyph: { flexDirection: 'row', gap: ds.space.xs },
    pauseBar: { width: 4, height: 16, borderRadius: ds.radius.pill, backgroundColor: p.textSecondary },
    deck: { gap: ds.space.md },
    songTile: { alignSelf: 'center', width: 160, height: 160, borderRadius: ds.radius.md, overflow: 'hidden' },
}));
