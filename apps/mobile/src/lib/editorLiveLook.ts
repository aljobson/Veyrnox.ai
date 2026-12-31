import { requireOptionalNativeModule } from 'expo-modules-core';
import type { VideoPlayer } from 'expo-video';
import { evaluatedParameters, FILTER_DEFAULTS } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { neutralColour } from '../../../../app/veyrnox/_lib/editorColour.mjs';
import type { Clip } from './nativeEditorModel';

type LiveCompositor = { setLiveLook?(player: VideoPlayer, look: string | null): void };

function compositor() {
    try { return requireOptionalNativeModule<LiveCompositor>('VeyrnoxEditorCompositor'); }
    catch { return null; }
}
/** True when the phone can draw a clip's filter and colour on the video while it plays. */
export function canShowLiveLook() {
    return typeof compositor()?.setLiveLook === 'function';
}
/** What the player has to draw `offset` frames into the clip, or null when the video is shown as it is. */
export function liveLook(clip: Clip, offset: number): string | null {
    const { filter, colour } = evaluatedParameters(clip, offset);
    const plain = (Object.keys(FILTER_DEFAULTS) as (keyof typeof FILTER_DEFAULTS)[]).every(key => filter[key] === FILTER_DEFAULTS[key]);
    return plain && neutralColour(colour) ? null : JSON.stringify({ filter, colour });
}
export function showLiveLook(player: VideoPlayer, look: string | null) {
    try { compositor()?.setLiveLook?.(player, look); }
    catch { /* The video still plays, in its own colours. */ }
}
