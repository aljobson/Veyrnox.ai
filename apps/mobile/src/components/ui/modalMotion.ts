import { lastKnownReducedMotion } from './useReducedMotion';

export type ModalEntrance = 'slide' | 'fade';

// Reduce Motion turns a modal's entrance off. The modal still appears and dismisses; only the movement is removed.
// A modal that mounts already open starts its entrance on its first render, before its own read answers (null), so it
// uses the last answer the app had. With no answer at all yet, the entrance keeps its normal motion.
export function modalAnimationType(reduced: boolean | null, entrance: ModalEntrance): 'none' | ModalEntrance {
    return (reduced ?? lastKnownReducedMotion()) === true ? 'none' : entrance;
}
