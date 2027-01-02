import { useState } from 'react';
import type { Closing } from '../../../../../app/veyrnox/_lib/editorClosing.mjs';
import { speedFilm } from '../../../../../app/veyrnox/_lib/editorSpeedFilm.mjs';
import type { ProjectDocument } from '../../lib/editorBridge';
import { shortenedVoice } from '../../lib/editorCloseGap';
import { documentProblem } from '../../lib/editorDocumentGate';
import type { SpeedResult } from '../../lib/editorSpeedEdit';
import { clipAt, invalidateChangedSemanticMasks, timelineOf, type Clip, type Timeline } from '../../lib/nativeEditorModel';
import { coverAfterSpeed } from '../../lib/projectCover';

type Heard = Pick<Closing, 'unseen' | 'waveforms'>;
type FirstFilm = Heard & { readonly id: string; readonly lastTry: number; readonly document: ProjectDocument };
type Session = Heard & {
    document: ProjectDocument | null; currentDocument(): ProjectDocument | null; markDocument(next: ProjectDocument): { status: string }; getEditRevision(excludeBackups: boolean): number;
};
export type ApplySpeed = (id: string, edit: (timeline: Timeline) => SpeedResult) => Extract<SpeedResult, { refused: unknown }> | { saved: boolean; shortenedVoice: boolean };

const speedOf = (timeline: Timeline, id: string) => { const { rate = 1, speedCurve = [] } = clipAt(timeline, { track: 'video', id }) as Clip; return JSON.stringify([rate, speedCurve]); };

/** Puts a clip of the simple view at another speed, and the film around it in its new place. Each further try on that clip starts from the film before the first one, until something else is edited. */
export function useSpeedFilm({ document, currentDocument, markDocument, getEditRevision, unseen, waveforms }: Session): ApplySpeed {
    const [tried, setTried] = useState<FirstFilm | null>(null);
    return (id, edit) => {
        const current = currentDocument() ?? document, revision = getEditRevision(true);
        if (!current) return { saved: false, shortenedVoice: false };
        const again = tried?.id === id && tried.lastTry === revision, first = again ? tried : { id, lastTry: revision, document: current, unseen, waveforms };
        const before = timelineOf(first.document.timeline), result = edit(before);
        if ('refused' in result) return result;
        const made = (film: Timeline) => ({ ...current, schema_version: 3 as const, timeline: invalidateChangedSemanticMasks(before, film) });
        const next = again && speedOf(before, id) === speedOf(result.timeline, id) ? before
            : speedFilm(before, result.timeline, id, { unseen: first.unseen, waveforms: first.waveforms, accepts: film => documentProblem(made(film)) === null });
        const { cover } = first.document, saved = markDocument(cover ? { ...made(next), cover: coverAfterSpeed(cover, before, next, id, first.unseen) } : made(next)).status === 'accepted';
        if (saved) setTried({ ...first, lastTry: getEditRevision(true) });
        return { saved, shortenedVoice: shortenedVoice(before, next) };
    };
}
