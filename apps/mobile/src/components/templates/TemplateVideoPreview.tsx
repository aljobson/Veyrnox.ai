import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet } from 'react-native';
import { t } from '../../lib/i18n';
import { previewQueue, STALL_MS } from '../../lib/previewQueue';

interface TemplateVideoPreviewProps { readonly url: string; onFail(): void }

// Plays one video template's preview over its poster, muted and looping. TemplatePreviewControls loads this file only
// while a tile is playing, so a list of templates holds no video players. A preview that cannot load hands back to the poster.
// Only a few previews load at once (previewQueue): a waiting one shows its poster and holds no player.
export function TemplateVideoPreview({ url, onFail }: TemplateVideoPreviewProps) {
    const [started, setStarted] = useState(false);
    // The cached loader gives up after 5 seconds without an answer, which a weak signal can take. A second try streams
    // the clip the ordinary way, with the system's own patience, before the tile goes back to its poster.
    const [cached, setCached] = useState(true);
    const leave = useRef<(() => void) | null>(null);
    useEffect(() => {
        const leaveQueue = previewQueue.join(() => setStarted(true));
        leave.current = leaveQueue;
        return leaveQueue;
    }, []);
    const settled = useCallback(() => leave.current?.(), []);
    const failed = () => {
        if (cached) return setCached(false);
        settled();
        onFail();
    };
    return started ? <PlayingPreview key={`${cached}:${url}`} url={url} cached={cached} onFail={failed} onSettled={settled} /> : null;
}

function PlayingPreview({ url, cached, onFail, onSettled }: TemplateVideoPreviewProps & { readonly cached: boolean; onSettled(): void }) {
    // Cached on the phone: a loop, or scrolling back to a tile, does not download the clip again.
    const source = useMemo(() => ({ uri: url, useCaching: cached }), [url, cached]);
    const player = useVideoPlayer(source, (p) => { p.muted = true; p.loop = true; });
    const latestOnFail = useRef(onFail);
    latestOnFail.current = onFail;
    useEffect(() => {
        const sub = player.addListener('statusChange', ({ status }) => {
            if (status === 'readyToPlay') onSettled();
            if (status === 'error') latestOnFail.current();
        });
        const stalled = setTimeout(onSettled, STALL_MS);
        player.play();
        return () => { clearTimeout(stalled); sub.remove(); player.pause(); };
    }, [player, onSettled]);
    return <VideoView player={player} nativeControls={false} contentFit="cover" style={StyleSheet.absoluteFill} accessibilityLabel={t('job.playVideo')} />;
}
