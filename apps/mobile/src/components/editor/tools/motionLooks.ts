import { MOTION_LOOKS } from '../../../../../../app/veyrnox/_lib/editorAnimationCatalog.mjs';
import { t } from '../../../lib/i18n';

export type MotionGroup = 'in' | 'out' | 'both' | 'loop' | 'camera' | 'text';
export type MotionLook = { id: string; in?: string; out?: string; combo?: string; duration?: number; period?: number; amount?: number };
export const motionLooks = MOTION_LOOKS as unknown as Readonly<Record<MotionGroup, readonly MotionLook[]>>;
/** A picture has no words to uncover, so it has no Words group. */
export const motionGroups = (text: boolean): readonly MotionGroup[] => ['in', 'out', 'both', 'loop', 'camera', ...(text ? ['text' as const] : [])];
type Key = Parameters<typeof t>[0];
const GROUP_NAMES: Record<MotionGroup, Key> = { in: 'editorText.in', out: 'editorText.out', both: 'editorText.motion.both', loop: 'editorText.loop', camera: 'editorText.motion.camera', text: 'editorText.motion.words' };
export const motionGroupName = (group: MotionGroup) => t(GROUP_NAMES[group]);

const EDGE_NAMES: Record<string, Key> = {
    fade: 'editorText.animationName1', 'slide-left': 'editorText.animationName2', 'slide-right': 'editorText.animationName3', 'slide-up': 'editorText.animationName4', 'slide-down': 'editorText.animationName5',
    zoom: 'editorText.animationName6', spin: 'editorText.animationName7', bounce: 'editorText.animationName8', 'wipe-left': 'editorText.animationName9', 'wipe-right': 'editorText.animationName10', 'wipe-up': 'editorText.animationName11', 'wipe-down': 'editorText.animationName12',
    pop: 'editorText.motion.look.pop', drop: 'editorText.motion.look.drop', shrink: 'editorText.motion.look.shrink', rise: 'editorText.motion.look.rise', elastic: 'editorText.motion.look.elastic',
};
const LOOP_NAMES: Record<string, Key> = {
    float: 'editorText.loopName1', pulse: 'editorText.loopName2', spin: 'editorText.loopName3', drift: 'editorText.loopName4', sway: 'editorText.loopName5', wobble: 'editorText.loopName6', bounce: 'editorText.loopName7',
    breathe: 'editorText.motion.look.breathe', pendulum: 'editorText.motion.look.pendulum', shake: 'editorText.motion.look.shake', jitter: 'editorText.motion.look.jitter', orbit: 'editorText.motion.look.orbit',
    heartbeat: 'editorText.motion.look.heartbeat', 'glide-left': 'editorText.motion.look.glideLeft', 'glide-right': 'editorText.motion.look.glideRight',
    'camera-in': 'editorText.motion.look.pushIn', 'camera-out': 'editorText.motion.look.pullOut', 'camera-left': 'editorText.motion.look.panLeft', 'camera-right': 'editorText.motion.look.panRight',
    'camera-up': 'editorText.motion.look.driftUp', 'camera-down': 'editorText.motion.look.driftDown',
};
const PAIR_NAMES: Record<string, Key> = {
    'both-pop': 'editorText.motion.look.pop', 'both-rise': 'editorText.motion.look.rise', 'both-through': 'editorText.motion.look.through', 'both-twirl': 'editorText.motion.look.twirl',
    'both-elastic': 'editorText.motion.look.elastic', 'both-stomp': 'editorText.motion.look.stomp',
    'text-words': 'editorText.motion.look.wordByWord', 'text-letters': 'editorText.motion.look.typewriter', 'text-type-pulse': 'editorText.motion.look.typePulse', 'text-word-beat': 'editorText.motion.look.wordBeat',
    'text-flicker': 'editorText.motion.look.flicker', 'text-lift': 'editorText.motion.look.lift', 'text-impact': 'editorText.motion.look.impact', 'text-gentle': 'editorText.motion.look.gentle',
};
/** The name of a look, or null when it has none: a test keeps that from happening. */
export function motionLookName(look: MotionLook): string | null {
    const key = PAIR_NAMES[look.id] ?? (look.combo ? LOOP_NAMES[look.combo] : EDGE_NAMES[look.in ?? look.out ?? '']);
    return key ? t(key) : null;
}
