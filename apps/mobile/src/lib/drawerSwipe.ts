// A drawer closes by sliding toward its own edge. "Pull" is the distance dragged toward that edge: it is positive
// while the drag closes the drawer, and a drag away from the edge does nothing.
const CLOSE_FRACTION = 0.35;
const FLICK_VELOCITY = 0.6;

export function clampPull(pull: number): number {
    return Math.max(0, pull);
}

// Close on a long pull, or on a quick flick toward the edge that has pulled the drawer at all.
export function shouldCloseDrawer(pull: number, pullVelocity: number, width: number): boolean {
    return pull >= width * CLOSE_FRACTION || (pull > 0 && pullVelocity >= FLICK_VELOCITY);
}
