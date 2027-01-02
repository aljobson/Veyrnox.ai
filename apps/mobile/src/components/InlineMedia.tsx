import { rawText } from '../lib/i18n/translate';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { VideoView, useVideoPlayer, type VideoPlayer, type VideoThumbnail } from 'expo-video';
import { Image } from 'expo-image';
import { Icon, Text, themedStyles, useThemedStyles } from './ui';
import { ds } from '../theme';
import { t } from '../lib/i18n';
import { AudioSeekBar } from './AudioSeekBar';
import { SongCover } from './library/MediaTape';
import { claimAudioFocus, releaseAudioFocus } from '../lib/audioFocus';
import { useAnnouncement } from '../lib/useAnnouncement';

/** `renew` asks for a new link to the same file, or null if it should no longer play. */
export function InlineMedia({ url, label, audio = false, onReady, autoplay = false, renew }: { url: string; label: string; audio?: boolean; onReady?: () => void; autoplay?: boolean; renew?: () => Promise<string | null> }) {
    const styles = useThemedStyles(sheets);
    const started = useRef(false);
    const autoplayConsumed = useRef(false);
    const focusId = useRef(Symbol('inline-media')).current;
    const [playing, setPlaying] = useState(false);
    const player = useVideoPlayer(url, instance => { instance.muted = true; instance.loop = false; instance.timeUpdateEventInterval = 0.5; });
    const { play: start, pause, seek, follow, wanted, failed } = useLastingLink(player, renew);
    // Any start uses up autoplay, or a file that loads after the person has left would play by itself.
    const play = useCallback(() => { autoplayConsumed.current = true; claimAudioFocus(focusId, pause); start(); }, [focusId, pause, start]);
    useAnnouncement(failed ? t('common.error') : null);
    useEffect(() => {
        if (player.status === 'readyToPlay') onReady?.();
        const ready = player.addListener('statusChange', ({ status }) => {
            if (status !== 'readyToPlay') return;
            onReady?.();
            if (autoplay && !autoplayConsumed.current) play();
        });
        return () => ready.remove();
    }, [autoplay, player, onReady, play]);
    useEffect(() => {
        if (!autoplay || autoplayConsumed.current || player.status !== 'readyToPlay') return;
        play();
    }, [autoplay, player, player.status, play]);
    useEffect(() => {
        // User controls remain authoritative after the one-shot Ready-card intent is consumed.
        const playingListener = player.addListener('playingChange', ({ isPlaying }) => {
            setPlaying(isPlaying);
            if (isPlaying) claimAudioFocus(focusId, pause); else if (!wanted.current) releaseAudioFocus(focusId);
            if (isPlaying && !started.current) { started.current = true; player.muted = false; }
        });
        const state = AppState.addEventListener('change', value => { if (value !== 'active') pause(); });
        return () => { releaseAudioFocus(focusId); playingListener.remove(); state.remove(); };
    }, [player, focusId, pause, wanted]);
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
    useFocusEffect(useCallback(() => pause, [pause]));
    const controls = (
        <>
            <AudioControls player={player} playing={playing} label={label} follow={follow} onPlay={play} onPause={pause} onSeek={seek} />
            {failed ? <Text variant="body" tone="danger" accessibilityLiveRegion="polite">{t('common.error')}</Text> : null}
        </>
    );
    // iOS 26 draws nothing for native controls on an audio-only item, so audio gets its own controls
    // on the same player. The view stays mounted (out of sight) so playback is unchanged.
    if (audio) return (
        <View style={styles.deck}>
            <View style={styles.songTile}><SongCover /></View>
            <VideoView player={player} nativeControls={false} style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" />
            {controls}
        </View>
    );
    const view = <VideoView player={player} nativeControls={false} contentFit="contain" accessibilityLabel={rawText(label)} style={styles.media} />;
    return (
        <View style={styles.deck}>
            <View style={styles.frame}>
            {view}
            {poster && resting && !playing ? (
                <Pressable testID="inline-media-poster" accessibilityRole="button" accessibilityLabel={rawText(label)} onPress={() => { if (isAtEnd(player.currentTime, player.duration)) seek(0); play(); }} style={styles.poster}>
                    <Image source={poster} contentFit="contain" style={styles.fill} />
                    <View style={styles.play}><Icon name="playFill" tone="primary" /></View>
                </Pressable>
            ) : null}
            </View>
            {controls}
        </View>
    );
}
const POSTER_AT_S = 0.5;
export const MEDIA_HEIGHT = 260;
export const isAtEnd = (time: number, length: number) => length > 0 && time >= length - 0.05;
// A file link lasts 15 minutes, and counts as old a little before that.
const LINK_MS = 12 * 60_000;
export const isOldLink = (askedAt = Date.now()) => Date.now() - askedAt > LINK_MS;
// With an old link the player plays what it already holds, then iOS stops as "loading" for good and Android fails.
// A player that should be playing is then given a new link and carries on from the same place.
// The phone's own controls do not say whether a player should be playing. With `evenPaused` it gets a new link whenever
// it needs one, and then goes on or stays paused by itself. `askedAt` is for a link that is older than its player.
export function useLastingLink(player: VideoPlayer, renew?: () => Promise<string | null>, { askedAt, evenPaused = false }: { askedAt?: number; evenPaused?: boolean } = {}) {
    const [failed, setFailed] = useState(false);
    const wanted = useRef(false), mounted = useRef(false), linkAt = useRef(0), waitingFor = useRef<'link' | 'file' | null>(null);
    // Where Play starts from, kept here because a player that loses its file forgets it.
    const place = useRef(0);
    const version = useRef(0);
    const ask = useRef(renew);
    ask.current = renew;
    const pause = useCallback(() => { wanted.current = false; player.pause(); }, [player]);
    const seek = useCallback((to: number) => { place.current = to; player.currentTime = to; }, [player]);
    // Takes the player's time and gives back the time to show. A file that is lost or still on its way does not move the place.
    const follow = useCallback((time: number) => {
        // Without a file, or with one that is still loading, the player reports NaN (iOS) or 0, and it has no length.
        const isTime = time > 0 || (time === 0 && player.duration > 0);
        if (waitingFor.current === 'file' || !isTime) return place.current;
        place.current = isAtEnd(time, player.duration) ? 0 : time;
        return time;
    }, [player]);
    const carryOn = useCallback(async (tapped = false) => {
        const ticket = version.current;
        const isDone = () => ticket !== version.current || !(evenPaused ? mounted.current : wanted.current);
        if (!ask.current || isDone() || waitingFor.current) return;
        const giveUp = () => { pause(); setFailed(true); };
        const needsLink = () => {
            const { status, duration } = player;
            // On iOS a player that has lost its file can still claim to be ready, but then it has no length.
            const hasNoFile = status === 'error' || (status !== 'loading' && !(duration > 0));
            return isOldLink(linkAt.current) ? hasNoFile || status === 'loading' : hasNoFile && tapped;
        };
        if (!needsLink()) { if (player.status === 'error') giveUp(); return; }
        waitingFor.current = 'link';
        try {
            const next = await ask.current();
            if (isDone()) return;
            if (!next) { pause(); return; }
            // An old link can still work, and then the clip plays by now.
            if (!needsLink()) return;
            waitingFor.current = 'file';
            await player.replaceAsync(next);
            if (ticket !== version.current) return;
            player.currentTime = place.current;
            linkAt.current = Date.now();
            if (wanted.current && (tapped || !evenPaused)) player.play();
        } catch {
            if (!isDone() && needsLink()) giveUp();
        } finally {
            if (ticket === version.current) waitingFor.current = null;
        }
    }, [player, evenPaused, pause]);
    const play = useCallback(() => {
        wanted.current = true;
        setFailed(false);
        player.play();
        void carryOn(true);
    }, [player, carryOn]);
    const playNewFile = useCallback((linkAskedAt: number) => {
        version.current++;
        waitingFor.current = null;
        linkAt.current = linkAskedAt;
        wanted.current = true;
        setFailed(false);
        seek(0);
        player.play();
    }, [player, seek]);
    useEffect(() => {
        mounted.current = true;
        linkAt.current = askedAt ?? Date.now();
        const status = player.addListener('statusChange', () => void carryOn());
        const ended = player.addListener('playToEnd', () => { wanted.current = false; });
        const playing = player.addListener('playingChange', ({ isPlaying }) => {
            if (isPlaying) setFailed(false);
            // The phone can pause a player by itself, and play it on. In a stall the player is not ready.
            if (player.status === 'readyToPlay') wanted.current = isPlaying;
        });
        return () => { mounted.current = false; status.remove(); ended.remove(); playing.remove(); };
    }, [player, askedAt, carryOn]);
    return { playNewFile, play, pause, seek, follow, wanted, failed };
}
export function useProgress(player: VideoPlayer, follow: (time: number) => number) {
    const [position, setPosition] = useState(0);
    const [duration, setDuration] = useState(0);
    useEffect(() => {
        // A player that has lost its file has no length either, so the last one is kept.
        const time = player.addListener('timeUpdate', ({ currentTime }) => { setPosition(follow(currentTime)); if (player.duration > 0) setDuration(player.duration); });
        const loaded = player.addListener('sourceLoad', ({ duration: length }) => { if (length > 0) setDuration(length); });
        const ended = player.addListener('playToEnd', () => setPosition(player.duration));
        return () => { time.remove(); loaded.remove(); ended.remove(); };
    }, [player, follow]);
    return { position, setPosition, duration };
}
function AudioControls({ player, playing, label, follow, onPlay, onPause, onSeek }: { player: VideoPlayer; playing: boolean; label: string; follow: (time: number) => number; onPlay: () => void; onPause: () => void; onSeek: (to: number) => void }) {
    const styles = useThemedStyles(sheets);
    const { position, setPosition, duration } = useProgress(player, follow);
    const seek = (to: number) => {
        const next = Math.min(Math.max(0, to), duration > 0 ? duration : 0);
        onSeek(next);
        setPosition(next);
    };
    const toggle = () => {
        if (playing) { onPause(); return; }
        if (isAtEnd(player.currentTime, duration)) seek(0);
        onPlay();
    };
    return (
        <View style={styles.controls}>
            <Pressable testID="inline-audio-toggle" accessibilityRole="button" accessibilityLabel={t(playing ? 'editor.pause' : 'editor.play')} accessibilityHint={rawText(label)}
                accessibilityState={{ selected: playing }} onPress={toggle} style={styles.toggle}>
                <Icon name={playing ? 'pauseFill' : 'playFill'} tone="primary" />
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
    // Full width, or a parent that centres its children squeezes the picture and the seek bar to nothing.
    deck: { width: '100%', gap: ds.space.md },
    songTile: { alignSelf: 'center', width: 160, height: 160, borderRadius: ds.radius.md, overflow: 'hidden' },
}));
