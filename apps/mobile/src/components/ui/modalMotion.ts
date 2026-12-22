export type ModalEntrance = 'slide' | 'fade';

// Reduce Motion turns a modal's entrance off. The modal still appears and dismisses; only the movement is removed.
// null means the setting is not known yet, so the entrance keeps its normal motion until the system answers.
export function modalAnimationType(reduced: boolean | null, entrance: ModalEntrance): 'none' | ModalEntrance {
    return reduced === true ? 'none' : entrance;
}
