import { t } from './i18n';
import { Asset } from 'expo-asset';
import { forestRelayExample } from './canvasV2Examples.mjs';

// Shared example project name, kept verbatim across platforms.
const forestRelayTitle = 'Forest Relay';

export function example() {
    const b = forestRelayExample({
        board: forestRelayTitle,
        characterSheet: t('canvas.characterSheet'),
        sceneA: t('canvas.sceneA'),
        sceneB: t('canvas.sceneB'),
        film: t('canvas.film'),
    });
    // Five-second study, not the target running time in the storyboard.
    const film = b.nodes.find((n) => n.id === 'multi-shot-film');
    if (film?.media) film.media.durationSec = 5;
    return b;
}
const local: Record<string, number> = {
    '/showcase/creator-community-midnight-forest-run.jpg': require('../../../../public/showcase/creator-community-midnight-forest-run.jpg'),
    '/showcase/creator-alien-forest-flight.jpg': require('../../../../public/showcase/creator-alien-forest-flight.jpg'),
    '/showcase/creator-community-forest-umbrella-shift.jpg': require('../../../../public/showcase/creator-community-forest-umbrella-shift.jpg'),
    '/showcase/creator-community-midnight-forest-run.mp4': require('../../../../public/showcase/creator-community-midnight-forest-run.mp4'),
};
export function resource(src?: string) {
    if (!src || !Object.hasOwn(local, src)) return '';
    const a = Asset.fromModule(local[src]);
    return a.localUri || a.uri;
}
