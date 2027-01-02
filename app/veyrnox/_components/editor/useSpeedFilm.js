'use client';
import { useRef } from 'react';
import { speedTry } from '../../_lib/editorSpeedFilm.mjs';

/** Plays a clip at another speed, as one step for Undo, and moves what comes later with the end of the clip. */
export function useSpeedFilm(apply) {
    const tried = useRef(null);
    return (id, edit) => {
        let next;
        if (apply(film => { next = speedTry(tried.current, film, id, edit); return next.last; })) tried.current = next;
    };
}
