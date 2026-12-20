import { useEffect, useState } from 'react';
import { takeVideoHint } from '../../lib/introDraft';

type Selection = { owner: string | null; modelId: string; hint: ReturnType<typeof takeVideoHint> };

export function useVideoIntro(owner: string | null, modelId: string, profileEpoch: number) {
    const [selection, setSelection] = useState<Selection>();
    useEffect(() => {
        // Taking consumes the hint. A hydration replay must not erase the first result.
        const hint = takeVideoHint(owner, modelId);
        setSelection(previous => !hint && previous?.owner === owner && previous.modelId === modelId
            ? previous : { owner, modelId, hint });
    }, [owner, modelId, profileEpoch]);
    return selection?.owner === owner && selection.modelId === modelId ? selection.hint : undefined;
}
