import { useCallback, useMemo, useState } from 'react';
import { unseenClips, type ClipShape, type ClipShapes } from '../../lib/editorUnseen';
import type { Timeline } from '../../lib/nativeEditorModel';

const NO_SHAPES: ClipShapes = {};

/** The clips that cannot be seen in the film. `learn` takes the shape of a file once a picture of it has been read. */
export function useUnseenClips(timeline: Timeline) {
    const [shapes, setShapes] = useState(NO_SHAPES);
    const learn = useCallback((mediaId: string, { width, height }: ClipShape) => setShapes(known =>
        known[mediaId]?.width === width && known[mediaId]?.height === height ? known : { ...known, [mediaId]: { width, height } }), []);
    return { unseen: useMemo(() => unseenClips(timeline, shapes), [timeline, shapes]), learn };
}
