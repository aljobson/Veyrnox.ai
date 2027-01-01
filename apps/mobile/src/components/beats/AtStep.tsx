import type { ReactNode } from 'react';
import { useStored, type ValueStore } from '../../lib/valueStore';

/** Draws what follows the playhead. Only this redraws on a step, not the editor around it. */
export function AtStep({ playhead, children }: { readonly playhead: ValueStore<number | null>; children(step: number | null): ReactNode }) {
    return <>{children(useStored(playhead))}</>;
}
