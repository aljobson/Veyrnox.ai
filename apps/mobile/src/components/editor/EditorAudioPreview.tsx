import { useVideoPlayer, type VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { trackAudible } from '../../../../../app/veyrnox/_lib/editorSelection.mjs';
import type { ApiClient } from '../../lib/api';
import { editorClipGain, editorPlaybackRate, editorSourceTimeSeconds, forgetEditorMediaAddress, resolveEditorMediaSource } from '../../lib/editorPreview';
import { setIfChanged } from '../../lib/editorPlayerSync';
import type { Clip, Media, Timeline } from '../../lib/nativeEditorModel';

// Load a sound shortly before its clip begins, so it starts on time.
const PRELOAD_SECONDS = 3;
const PLAYING_DRIFT_SECONDS = 0.2;
const PAUSED_DRIFT_SECONDS = 0.02;
// A seek needs time to land. Seeking again on every frame would stop the sound from ever starting.
const SEEK_SETTLE_MS = 500;

interface PreviewProps {
    readonly api: Pick<ApiClient, 'request'>;
    readonly timeline: Timeline;
    readonly frame: number;
    readonly playing: boolean;
    readonly localMediaUris: Readonly<Record<string, string>>;
    onFailure(clipId: string, failed: boolean): void;
}

/** Plays the clips on the sound tracks: music, voiceovers and effects. Draws nothing. */
export function EditorAudioPreview({ api, timeline, frame, playing, localMediaUris, onFailure }: PreviewProps) {
    const preload = PRELOAD_SECONDS * timeline.fps;
    return <>{timeline.audio.map(clip => {
        const media = clip.mediaId ? timeline.media[clip.mediaId] : undefined;
        if (!media || frame < clip.start - preload || frame >= clip.start + clip.len) return null;
        const gain = trackAudible(timeline, clip) ? editorClipGain(clip, frame) : 0;
        return <AudioClip key={`${clip.id}:${media.id}`} api={api} clip={clip} media={media} frame={frame} fps={timeline.fps} gain={gain}
            playing={playing && frame >= clip.start} localUri={localMediaUris[media.id]} onFailure={onFailure} />;
    })}</>;
}

interface ClipProps {
    readonly clip: Clip;
    readonly frame: number;
    readonly fps: number;
    readonly gain: number;
    readonly playing: boolean;
    onFailure(clipId: string, failed: boolean): void;
}

function AudioClip({ api, media, localUri, ...props }: ClipProps & { readonly api: PreviewProps['api']; readonly media: Media; readonly localUri?: string }) {
    const { onFailure, playing, clip } = props;
    const [remoteUri, setRemoteUri] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const failed = useRef(false), wanted = useRef(playing);
    useLayoutEffect(() => { wanted.current = playing; }, [playing]);
    // A sound loads before it is played, when its file may still be on its way to this phone. Playing tries again, so
    // only a sound that fails while it should be heard is worth a message.
    const report = useCallback((value: boolean) => {
        failed.current = value;
        if (!value || wanted.current) onFailure(clip.id, value);
    }, [clip.id, onFailure]);
    // The file has arrived. This runs before its player can report a fault of its own.
    useLayoutEffect(() => { if (localUri && failed.current) report(false); }, [localUri, report]);
    const projectId = media.assetSource?.projectId, assetId = media.assetSource?.assetId;
    const remote = useMemo<Media>(() => ({ id: media.id, kind: media.kind, assetSource: projectId && assetId ? { projectId, assetId } : undefined }),
        [media.id, media.kind, projectId, assetId]);

    useEffect(() => {
        if (localUri) return;
        const controller = new AbortController();
        resolveEditorMediaSource(api, remote, controller.signal).then(source => {
            if (controller.signal.aborted) return;
            if (source) setRemoteUri(source.uri); else report(true);
        }, () => { if (!controller.signal.aborted) report(true); });
        return () => controller.abort();
    }, [api, localUri, remote, attempt, report]);
    // A signed address expires. Pressing Play again asks for a new one.
    useEffect(() => {
        if (!playing || !failed.current) return;
        report(false);
        setRemoteUri(null);
        setAttempt(value => value + 1);
    }, [playing, report]);
    useEffect(() => () => { if (failed.current) report(false); }, [report]);

    const uri = localUri ?? remoteUri;
    return uri ? <AudioPlayer key={`${uri}:${attempt}`} {...props} uri={uri} onError={report} /> : null;
}

function AudioPlayer({ uri, clip, frame, fps, gain, playing, onError }: Omit<ClipProps, 'onFailure'> & { readonly uri: string; onError(failed: boolean): void }) {
    const player = useVideoPlayer(uri, next => { next.loop = false; next.volume = 0; });
    const [status, setStatus] = useState<string>(player.status);
    const soughtAt = useRef(-Infinity);
    useEffect(() => {
        const update = (next: string) => { setStatus(next); if (next === 'error') { forgetEditorMediaAddress(uri); onError(true); } };
        const subscription = player.addListener('statusChange', event => update(event.status));
        update(player.status);
        return () => subscription.remove();
    }, [player, onError, uri]);
    useEffect(() => {
        if (status !== 'readyToPlay') {
            if (!playing) player.pause();
            return;
        }
        syncSound(player, clip, { wanted: editorSourceTimeSeconds(clip, frame, fps), rate: editorPlaybackRate(clip, frame), gain, playing }, soughtAt);
    }, [player, status, clip, frame, fps, gain, playing]);
    return null;
}

function syncSound(player: VideoPlayer, clip: Clip, next: { wanted: number; rate: number; gain: number; playing: boolean }, soughtAt: { current: number }) {
    // Reversed and frozen sound cannot be played live. The export still renders it.
    const audible = next.playing && !clip.reverse && clip.freezeFrame === undefined;
    const drift = Math.abs(player.currentTime - next.wanted);
    if (!audible) {
        player.pause();
        soughtAt.current = -Infinity;
        if (drift > PAUSED_DRIFT_SECONDS) player.currentTime = next.wanted;
        return;
    }
    const now = performance.now();
    if (drift > PLAYING_DRIFT_SECONDS && now - soughtAt.current > SEEK_SETTLE_MS) {
        soughtAt.current = now;
        player.currentTime = next.wanted;
    }
    setIfChanged(player, 'volume', next.gain);
    const pitch = clip.preservePitch === true;
    if (player.preservesPitch !== pitch) player.preservesPitch = pitch;
    // On iOS, setting the rate also starts the player, so set it only while the sound should play.
    setIfChanged(player, 'playbackRate', next.rate);
    if (!player.playing) player.play();
}
