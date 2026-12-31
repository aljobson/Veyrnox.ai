import { useEffect, useRef, useState } from 'react';
import { readInBackground } from '../../lib/editorMedia/turns';
import { decodeTimelineWaveform, waveformClipInputs, waveformSourceRange } from '../../lib/editorTimelineWaveform';
import type { Timeline } from '../../lib/nativeEditorModel';

type Wave = { key: string; peaks: number[] };
type Read = { key: string; controller: AbortController };

export function useEditorTimelineWaveforms(projectId: string, timeline: Timeline, localMediaUris: Readonly<Record<string, string>>,
    generation = 0, replacements: Readonly<Record<string, number>> = {}) {
    const reads = useRef(new Map<string, Read>());
    const [results, setResults] = useState(new Map<string, Wave>());
    // Files known to have no sound track. Trimming or splitting a clip does not change that, so they are not read again.
    const [silent, setSilent] = useState<ReadonlySet<string>>(new Set());
    const inputs = waveformClipInputs(timeline, localMediaUris).map(({ clip, uri }) => {
        const media = timeline.media[clip.mediaId!];
        const source = JSON.stringify([generation, projectId, media.id, replacements[media.id], media.assetSource, uri]);
        const key = JSON.stringify([source, timeline.fps, waveformSourceRange(clip, timeline.fps), clip.in, clip.len, clip.rate, clip.reverse, clip.speedCurve]);
        return { clip, uri, key, source };
    });
    useEffect(() => {
        const active = reads.current;
        return () => { for (const read of active.values()) read.controller.abort(); active.clear(); };
    }, []);
    // A document save can clone the entire timeline. Keep a settled entry, including an empty one,
    // until its source changes. Unrelated clips keep their reads and their peaks.
    useEffect(() => {
        const active = reads.current;
        const keys = new Map(inputs.map(({ clip, key }) => [clip.id, key]));
        for (const [id, read] of active) {
            if (keys.get(id) === read.key) continue;
            read.controller.abort(); active.delete(id);
        }
        if ([...results].some(([id, wave]) => keys.get(id) !== wave.key)) {
            setResults(old => new Map([...old].filter(([id, wave]) => keys.get(id) === wave.key)));
        }
        for (const { clip, uri, key, source } of inputs) {
            if (active.has(clip.id) || silent.has(source)) continue;
            const controller = new AbortController();
            active.set(clip.id, { key, controller });
            void readInBackground(signal => decodeTimelineWaveform(projectId, uri, clip, timeline.fps, signal), controller.signal)
                .then(peaks => {
                    if (controller.signal.aborted) return;
                    if (peaks === null) setSilent(old => new Set(old).add(source));
                    else if (peaks.length) setResults(old => new Map(old).set(clip.id, { key, peaks }));
                }).catch(() => { /* An unreadable clip keeps its ordinary tile. */ });
        }
    });
    const waveforms: Record<string, number[]> = {};
    for (const { clip, key, source } of inputs) {
        const wave = results.get(clip.id);
        // An empty entry says there is no sound, which takes the sound row away.
        if (silent.has(source)) waveforms[clip.id] = [];
        else if (wave?.key === key) waveforms[clip.id] = wave.peaks;
    }
    return waveforms;
}
