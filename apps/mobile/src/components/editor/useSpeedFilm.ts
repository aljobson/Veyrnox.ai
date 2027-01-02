import { useState } from 'react';
import type { ProjectDocument } from '../../lib/editorBridge';
import { shortenedVoice, type Closing } from '../../lib/editorCloseGap';
import { documentProblem } from '../../lib/editorDocumentGate';
import type { SpeedResult } from '../../lib/editorSpeedEdit';
import { coverAfterSpeed, speedFilm } from '../../lib/editorSpeedFilm';
import { clipAt, invalidateChangedSemanticMasks, timelineOf, type Clip, type Timeline } from '../../lib/nativeEditorModel';

type Heard = Pick<Closing, 'unseen' | 'waveforms'>;
type FirstFilm = Heard & { readonly id: string; /** The edit that the last try was. */ readonly revision: number; readonly document: ProjectDocument };
type Session = Heard & {
    document: ProjectDocument | null; currentDocument(): ProjectDocument | null; markDocument(next: ProjectDocument): { status: string }; getEditRevision(excludeBackups: boolean): number;
};
export type ApplySpeed = (id: string, edit: (timeline: Timeline) => SpeedResult) => Extract<SpeedResult, { refused: unknown }> | { saved: boolean; /** Music that someone chose got shorter. */ trimmed: boolean };

const speedOf = (timeline: Timeline, id: string) => { const { rate = 1, speedCurve = [] } = clipAt(timeline, { track: 'video', id }) as Clip; return JSON.stringify([rate, speedCurve]); };

/**
 * Puts a clip of the simple view at another speed, and the film around it in its new place. Whoever tries several speeds in a row gets each one
 * from the film before the first try, so nothing that had to get shorter on the way stays so, and the first speed gives the first film.
 */
export function useSpeedFilm({ document, currentDocument, markDocument, getEditRevision, unseen, waveforms }: Session): ApplySpeed {
    const [tried, setTried] = useState<FirstFilm | null>(null);
    return (id, edit) => {
        const current = currentDocument() ?? document, revision = getEditRevision(true);
        if (!current) return { saved: false, trimmed: false };
        const again = tried?.id === id && tried.revision === revision, first = again ? tried : { id, revision, document: current, unseen, waveforms };
        const before = { ...timelineOf(first.document.timeline), media: timelineOf(current.timeline).media }, result = edit(before);
        if ('refused' in result) return result;
        const made = (film: Timeline) => ({ ...current, schema_version: 3 as const, timeline: invalidateChangedSemanticMasks(before, film) });
        const next = again && speedOf(before, id) === speedOf(result.timeline, id) ? before
            : speedFilm(before, result.timeline, id, { unseen: first.unseen, waveforms: first.waveforms, accepts: film => documentProblem(made(film)) === null });
        const { cover } = first.document, saved = markDocument(cover ? { ...made(next), cover: coverAfterSpeed(cover, before, next, id) } : made(next)).status === 'accepted';
        if (saved) setTried({ ...first, revision: getEditRevision(true) });
        return { saved, trimmed: shortenedVoice(before, next) };
    };
}
