import type { VideoPlayer } from 'expo-video';
import type { Clip } from './nativeEditorModel';

const PLAYING_DRIFT_SECONDS = 0.2;
/** A seek needs time to land. Seeking again on every tick keeps a slow video from ever catching up. */
const SEEK_SETTLE_MS = 500;

/** What the last tick asked for, so a moved playhead can be told from a video that is running late. */
export type PlayerSync = { tickAt: number; wanted: number; soughtAt: number };
export const newPlayerSync = (): PlayerSync => ({ tickAt: -Infinity, wanted: NaN, soughtAt: -Infinity });

/** Players keep these in single precision, so 1.1 reads back as 1.10000002. Each write crosses to the native player. */
export function setIfChanged(player: VideoPlayer, name: 'volume' | 'playbackRate', value: number) {
    if (Math.fround(player[name]) !== Math.fround(value)) player[name] = value;
}

export function syncPlayer(player: VideoPlayer, clip: Clip, next: { wanted: number; playing: boolean; fps: number; rate: number; gain: number }, sync: { current: PlayerSync }) {
    const { wanted, playing, fps, rate, gain } = next;
    const still = clip.freezeFrame !== undefined;
    const running = playing && !clip.reverse && !still;
    const drift = Math.abs(player.currentTime - wanted);
    if (!running) {
        sync.current = newPlayerSync();
        // A reversed clip steps back one frame each tick, and a frozen one stays put.
        if (drift > 0.5 * rate / fps) player.currentTime = wanted;
    } else {
        const last = sync.current, now = performance.now();
        const expected = last.wanted + (now - last.tickAt) / 1000 * rate;
        const moved = !(Math.abs(wanted - expected) <= PLAYING_DRIFT_SECONDS);
        const seek = drift > PLAYING_DRIFT_SECONDS && (moved || now - last.soughtAt > SEEK_SETTLE_MS);
        if (seek) player.currentTime = wanted;
        sync.current = { tickAt: now, wanted, soughtAt: seek ? now : last.soughtAt };
    }
    // Freeze is represented by pausing; native playback parameters require a positive rate.
    setIfChanged(player, 'playbackRate', still ? 1 : Math.max(.1, rate));
    const pitch = clip.preservePitch === true;
    if (player.preservesPitch !== pitch) player.preservesPitch = pitch;
    setIfChanged(player, 'volume', gain);
    // Always pause: `playing` is reported late, and a stopped preview has no next tick to correct it.
    if (!running) player.pause(); else if (!player.playing) player.play();
}
