import { audioEffectsActive } from '../../../../app/veyrnox/_lib/editorAudioEffects.mjs';
import { audioProcessingActive } from '../../../../app/veyrnox/_lib/editorAudioSettings.mjs';
import { evaluatedMask } from '../../../../app/veyrnox/_lib/editorMask.mjs';
import { TEXT_DEFAULTS } from '../../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { FADED_SHAPES, livePictureWindows } from './editorLivePicture';
import type { EditorPreviewCapabilityUse, EditorPreviewPlan, EditorPreviewVisualPlan } from './editorPreviewPlan';
import { mergedTextStyle } from './editorTextEdit';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';

/** What the phone can do right now, apart from the project itself. */
export type LivePreviewPhone = {
    /** The phone colours a video while it plays, but not a picture. */
    coloursVideo: boolean;
    /** The phone's own text size. The preview's titles follow it and the export's do not. */
    textScale: number;
    fontReady?(family: string): boolean;
};

/** A blur is only as strong as in the export when the video fills the frame. */
const looksSame = ({ media, filter }: EditorPreviewVisualPlan, phone: LivePreviewPhone) =>
    phone.coloursVideo && media?.kind === 'video' && filter.blur <= 0;

const joinsSame = ({ transition }: EditorPreviewVisualPlan) =>
    !transition || (transition.blur <= 0 && transition.lightLeak <= 0 && !(transition.shape && FADED_SHAPES.has(transition.shape.kind)));

const masksSame = ({ clip, offset }: EditorPreviewVisualPlan) =>
    !!livePictureWindows(clip, offset, 1, 1).mask && evaluatedMask(clip, offset).feather <= 0;

/** The preview draws an outline as a soft shadow, which only passes for one at the default hairline, and a box without its margin. */
function titlesSame(item: TextClip, phone: LivePreviewPhone) {
    const style = mergedTextStyle(item);
    return phone.textScale === 1 && style.strokeWidth <= TEXT_DEFAULTS.strokeWidth && style.backgroundOpacity <= 0;
}

/** Players have no equaliser, panning, echo or voice effects, cannot run backwards and stop at full volume. */
const soundsSame = (clip: Clip) => !clip.reverse && !clip.pan && (clip.volume ?? 1) <= 1
    && !Object.values(clip.eq ?? {}).some(Boolean) && !audioEffectsActive(clip.audioEffects)
    && !audioProcessingActive({ audioProcessing: clip.audioProcessing });

/** A hidden track is still heard in the export, but the preview loads no player for its videos. */
const playerLoaded = (clip: Clip, timeline: Timeline) => !timeline.video.includes(clip) || !timeline.tracks.some(({ id, hidden }) => id === clip.trackId && hidden);

function sameAsExport({ capability, itemId, detail }: EditorPreviewCapabilityUse, plan: EditorPreviewPlan, timeline: Timeline, phone: LivePreviewPhone): boolean {
    if (capability === 'caption-words') return true;
    if (capability === 'custom-font') return !!detail && !!phone.fontReady?.(detail);
    if (capability === 'text-layer') {
        const title = plan.texts.find(({ item }) => item.id === itemId);
        return !!title && titlesSame(title.item, phone);
    }
    if (capability === 'audio-mix') {
        const sound = [...timeline.video, ...timeline.audio].find(({ id }) => id === itemId);
        return !!sound && playerLoaded(sound, timeline) && soundsSame(sound);
    }
    // A title that wipes reports its own reveal, which the preview cuts in the same place.
    if (capability === 'animation-reveal') return true;
    const visual = plan.visuals.find(({ clip }) => clip.id === itemId);
    if (!visual) return false;
    if (capability === 'basic-filter' || capability === 'advanced-colour') return looksSame(visual, phone);
    if (capability === 'transition') return joinsSame(visual);
    return capability === 'mask' && masksSame(visual);
}

/** Whether the moving preview shows or plays this frame differently from the export. */
export function livePreviewDiffers(plan: EditorPreviewPlan, timeline: Timeline, phone: LivePreviewPhone): boolean {
    return plan.capabilities.unsupported.some(use => !sameAsExport(use, plan, timeline, phone));
}
