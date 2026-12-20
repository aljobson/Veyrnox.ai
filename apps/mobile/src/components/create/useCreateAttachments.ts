import { useState } from 'react';
import type { CreativeSourceHandoff } from '../../lib/creativeSourceHandoff';
import { legacyReferences, type GenerationReference, type Slot, type SlotName } from '../../lib/sources';

export function referencesFromHandoff(source: CreativeSourceHandoff | null) {
    return source?.references ?? legacyReferences(source?.uploaded ?? {}, source?.fromLibrary ?? {});
}

export function useCreateAttachments(source: CreativeSourceHandoff | null) {
    const [references, setReferences] = useState<readonly GenerationReference[]>(() => referencesFromHandoff(source));
    const [sending, setSending] = useState<Partial<Record<SlotName, boolean>>>({});
    const [unresolvedFile, setUnresolvedFile] = useState(false);
    const [attaching, setAttaching] = useState(false);

    // A mismatch blocks payment, but the person can still accept or cancel the offer.
    const uploading = attaching || Object.values(sending).some(Boolean);
    const waiting = uploading || unresolvedFile;

    function placeAttached(slots: readonly Slot[], added: readonly GenerationReference[]) {
        setReferences(all => {
            const next = [...all];
            for (const ref of added) {
                const room = slots.find(x => x.slot === ref.slot)?.maxFiles ?? 1;
                const alreadyPlaced = next.some(x => ref.origin === 'upload'
                    ? x.origin === 'upload' && x.key === ref.key
                    : x.origin === 'asset' && x.asset_id === ref.asset_id);
                if (!alreadyPlaced && next.filter(x => x.slot === ref.slot).length < room) next.push(ref);
            }
            return next;
        });
    }

    return {
        references, setReferences, setSending, attaching, setAttaching,
        unresolvedFile, setUnresolvedFile, uploading, waiting, placeAttached,
    };
}
