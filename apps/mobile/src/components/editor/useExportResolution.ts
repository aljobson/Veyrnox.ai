import { useEffect, useRef, useState } from 'react';
import { readEditorExportLimits } from '../../lib/editorCompositorNative';
import { readPhoneExportResolution, writePhoneExportResolution } from '../../lib/editorExportPreferences';
import { keepsFullRate, openingResolution, phoneResolutions, secondsIn, selectedLocalExportDimensions, type LocalExportResolution } from '../../lib/editorLocalExportSize';
import { FIRST_EXPORT_LIMITS, fitExportSize, type EditorExportLimits } from '../../lib/editorMedia/exportLimits';
import { hasSharpClip, type PictureSize } from '../../lib/editorSoftClips';
import type { Canvas, Media, Timeline } from '../../lib/nativeEditorModel';

/** What this phone can export. It stays at the first limits until the installed app has answered. */
export function useExportLimits(visible: boolean): EditorExportLimits {
    const [limits, setLimits] = useState(FIRST_EXPORT_LIMITS);
    useEffect(() => {
        if (!visible) return;
        let active = true;
        void readEditorExportLimits().then(value => { if (active) setLimits(value); });
        return () => { active = false; };
    }, [visible]);
    return limits;
}

type Props = { visible: boolean; account: string; timeline: Timeline; canvas: Canvas; limits: EditorExportLimits;
    measure: (media: Media) => Promise<PictureSize | null>; isBusy: () => boolean };

/**
 * The size of an export: what the person picks now, else what they picked last time on this phone, else the sharpest size
 * that their clips have the detail for. A size that the phone cannot make is used when picked, and is not saved.
 */
export function useExportResolution({ visible, account, timeline, canvas, limits, measure, isBusy }: Props) {
    const [picked, setPicked] = useState<LocalExportResolution | null>(null), [hasDetail, setHasDetail] = useState(false);
    const [saved, setSaved] = useState<LocalExportResolution | null>(null);
    const busy = useRef(isBusy);
    useEffect(() => { busy.current = isBusy; });
    const onPhone = phoneResolutions(limits), { width, height } = fitExportSize(selectedLocalExportDimensions(canvas, '4k'), limits);
    const canStartAt4k = onPhone.includes('4k') && keepsFullRate({ width, height }, secondsIn(timeline), limits);
    useEffect(() => {
        if (!visible) return;
        let active = true;
        void readPhoneExportResolution(undefined, account).then(value => { if (active) setSaved(value); });
        return () => { active = false; };
    }, [visible, account]);
    const looksAtClips = visible && canStartAt4k && picked === null && saved === null;
    useEffect(() => {
        if (!looksAtClips) return;
        let stopped = false;
        // The size on show must stay the size of an export that has started.
        void hasSharpClip(timeline, { width, height }, measure, () => stopped).then(found => { if (!stopped && !busy.current()) setHasDetail(found); });
        return () => { stopped = true; };
    }, [looksAtClips, timeline, width, height, measure]);
    const pick = (value: LocalExportResolution) => {
        setPicked(value);
        if (onPhone.includes(value)) void writePhoneExportResolution(value, undefined, account);
    };
    return { chosen: picked ?? openingResolution(onPhone, saved, canStartAt4k && hasDetail), isPicked: picked !== null, pick };
}
