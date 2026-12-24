import { createVideoPlayer, type VideoPlayer } from 'expo-video';

const MAX_SIDE = 720;

// The size comes from a picture of the video, not from its track: a phone recording is often stored sideways with a
// rotation, and only the picture is upright.
export function probeVideoSize(uri: string, timeoutMs = 8000): Promise<{ width: number; height: number } | null> {
    return new Promise(resolve => {
        let player: VideoPlayer | undefined, finished = false, asked = false;
        const subscriptions: { remove(): void }[] = [];
        const finish = (size: { width: number; height: number } | null) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            for (const subscription of subscriptions) subscription.remove();
            try { player?.release(); } catch { /* Already released by the native runtime. */ }
            resolve(size && size.width > 0 && size.height > 0 ? { width: size.width, height: size.height } : null);
        };
        const measure = () => {
            if (asked || !player) return;
            asked = true;
            player.generateThumbnailsAsync([0], { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).then(([picture]) => finish(picture ?? null), () => finish(null));
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        try {
            player = createVideoPlayer(uri);
            subscriptions.push(player.addListener('statusChange', event => {
                if (event.status === 'error') finish(null);
                else if (event.status === 'readyToPlay') measure();
            }));
            if (player.status === 'error') finish(null);
            else if (player.status === 'readyToPlay') measure();
        } catch { finish(null); }
    });
}
