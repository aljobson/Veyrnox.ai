import { useCallback, useMemo, useState } from 'react';
import { unseenClips, type ClipShape, type ClipShapes } from '../../lib/editorUnseen';
import { timelineOf } from '../../lib/nativeEditorModel';

const NO_SHAPES: ClipShapes = {};

/**
 * The clips that cannot be seen in the film. `stored` is the film as the project holds it, which only changes with an edit, so this is not worked
 * out again each time the screen is drawn. `learn` takes the shape of a file once a picture of it has been read.
 */
export function useUnseenClips(stored: unknown) {
    const [shapes, setShapes] = useState(NO_SHAPES);
    const learn = useCallback((mediaId: string, { width, height }: ClipShape) => setShapes(known =>
        known[mediaId]?.width === width && known[mediaId]?.height === height ? known : { ...known, [mediaId]: { width, height } }), []);
    return { unseen: useMemo(() => unseenClips(timelineOf(stored), shapes), [stored, shapes]), learn };
}
