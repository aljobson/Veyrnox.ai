import { useCallback, useEffect, useState } from 'react';
import { hasSeenEditorTour, markEditorTourSeen } from '../../lib/editorTourStore';
import { SHEET_CLOSE_MS } from './runAfterSheetCloses';

type EditorNotice = 'save' | 'privacy' | 'tour';
type FirstOpen = {
    /** The saved draft has been dealt with, so its restore sheet can no longer appear by itself. */
    draftDecided: boolean;
    /** Restore draft, or a save conflict from another device. */
    saveSheetOpen: boolean;
    /** null until the phone has said whether the notice was read. */
    privacyNotice: boolean | null;
    /** The tour belongs to the simple editor only. */
    simple: boolean;
};

/**
 * The sheets the editor raises by itself, one at a time: save, privacy notice, tour, and only then a sheet the link
 * asked for. iOS presents one sheet at a time; a second asked for before the first has gone never appears but still
 * catches every tap, so the editor looks frozen. The one that is up stays until it is answered; the next waits.
 */
export function useFirstOpenNotices({ draftDecided, saveSheetOpen, privacyNotice, simple }: FirstOpen) {
    const [tour, setTour] = useState<boolean | null>(null);
    const [shown, setShown] = useState<EditorNotice | null>(null);
    const [closing, setClosing] = useState(false);
    useEffect(() => {
        let live = true;
        void hasSeenEditorTour().then(seen => { if (live) setTour(!seen); });
        return () => { live = false; };
    }, []);
    useEffect(() => {
        if (!closing) return;
        const timer = setTimeout(() => setClosing(false), SHEET_CLOSE_MS);
        return () => clearTimeout(timer);
    }, [closing]);

    const wanted: Record<EditorNotice, boolean> = {
        save: saveSheetOpen,
        privacy: draftDecided && privacyNotice === true,
        tour: draftDecided && privacyNotice === false && simple && tour === true,
    };
    const next = (['save', 'privacy', 'tour'] as const).find(notice => wanted[notice]) ?? null;
    // Settled while rendering, so no frame is ever drawn with two sheets.
    if (shown && !wanted[shown]) { setShown(null); setClosing(true); }
    else if (!shown && !closing && next) setShown(next);

    const finishTour = useCallback(() => { setTour(false); void markEditorTourSeen(); }, []);
    return {
        shown,
        /** A sheet is on its way out. Taps wait for it, so they cannot open another underneath the next one. */
        closing,
        finishTour,
        done: draftDecided && privacyNotice === false && (!simple || tour === false) && !shown && !next && !closing,
    };
}
