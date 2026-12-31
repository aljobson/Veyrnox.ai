import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { withEditorExportSources } from '../../lib/editorExportSources';
import { CANONICAL_EDITOR_COMPOSITOR_CAPABILITIES } from '../../lib/editorLocalExport';
import { livePictureWindows } from '../../lib/editorLivePicture';
import { editorPreviewPlan, LEGACY_EDITOR_PREVIEW_CAPABILITIES, type EditorPreviewCapability } from '../../lib/editorPreviewPlan';
import type { ApiClient, ClientTask } from '../../lib/api';
import type { Timeline } from '../../lib/nativeEditorModel';

type Sources = Readonly<Record<string, string>>;
/** What the moving preview draws by itself. For the rest the phone has to make the still, and it needs the clip's file. */
const DRAWN_LIVE: readonly EditorPreviewCapability[] = [...LEGACY_EDITOR_PREVIEW_CAPABILITIES, 'transition', 'animation-reveal', 'mask',
    'basic-filter', 'advanced-colour', 'text-layer', 'caption-words', 'custom-font', 'audio-mix'];
/** A pause this long is a look at the picture, not a stop on the way to somewhere else. */
const SETTLE_MS = 500;
/** Files of this many pauses are kept, so going back and forth between two clips fetches each once. */
const KEPT = 4;

/** The media on screen that is only streamed, when something on it cannot be seen without its file. */
export function needsStillFiles(timeline: Timeline, frame: number, sources: Sources): string[] {
    const plan = editorPreviewPlan(timeline, frame, DRAWN_LIVE);
    const hidden = plan.capabilities.unsupported.length > 0 || plan.visuals.some(({ clip, offset }) =>
        !!clip.mask && clip.mask !== 'none' && !livePictureWindows(clip, offset, 1, 1).mask);
    if (!hidden) return [];
    const ids = plan.visuals.flatMap(({ clip }) => [clip.mediaId, clip.background?.type === 'image' ? clip.background.mediaId : undefined]);
    const missing = [...new Set(ids)].filter((id): id is string => !!id && !sources[id] && !!timeline.media[id] && timeline.media[id].kind !== 'graphic');
    return missing.length && editorPreviewPlan(timeline, frame, CANONICAL_EDITOR_COMPOSITOR_CAPABILITIES).capabilities.exact ? missing : [];
}

/** The files the paused picture is made from: those on the phone, and those fetched for clips that are only streamed. */
export function useStillSources({ enabled, api, account, project, beginTask, timeline, frame, localMediaUris }: {
    enabled: boolean; api: Pick<ApiClient, 'request'>; account: string; project: string; beginTask?: () => ClientTask;
    timeline: Timeline; frame: number; localMediaUris: Record<string, string>;
}): Record<string, string> {
    const [fetched, setFetched] = useState<readonly { files: Sources; release(): void }[]>([]);
    const sources = useMemo(() => fetched.length ? Object.assign({}, ...fetched.map(run => run.files), localMediaUris) as Record<string, string> : localMediaUris, [fetched, localMediaUris]);
    const needed = useMemo(() => enabled ? needsStillFiles(timeline, frame, sources).join('|') : '', [enabled, timeline, frame, sources]);
    const latest = useRef({ api, account, project, beginTask, timeline, frame, localMediaUris }), tried = useRef(new Set<string>());
    const closing = useRef<AbortController | null>(null), held = useRef<(() => void)[]>([]);
    useLayoutEffect(() => { latest.current = { api, account, project, beginTask, timeline, frame, localMediaUris }; });
    useEffect(() => {
        const abort = new AbortController(); closing.current = abort;
        return () => { abort.abort(); held.current.forEach(release => release()); held.current = []; };
    }, []);
    // The oldest files go only once nothing on screen points at them.
    useEffect(() => { while (held.current.length > KEPT) { tried.current.clear(); held.current.shift()?.(); } }, [fetched]);
    useEffect(() => {
        if (!needed || tried.current.has(needed)) return;
        const timer = setTimeout(() => {
            const now = latest.current, task = now.beginTask?.(), signal = closing.current?.signal;
            if (!task || !signal || signal.aborted) return;
            tried.current.add(needed);
            const shown = new Set(editorPreviewPlan(now.timeline, now.frame, DRAWN_LIVE).visuals.map(visual => visual.clip.id));
            // The files are deleted once `consume` ends, so it lasts as long as they are wanted.
            // It is given only the files on the phone, not another fetch's: those go when that fetch is let go.
            const again = () => { tried.current.delete(needed); };
            void withEditorExportSources<void>({ api: now.api, task, account: now.account, projectId: now.project, localMediaUris: now.localMediaUris, signal,
                timeline: { ...now.timeline, video: now.timeline.video.filter(clip => shown.has(clip.id)), audio: [] } }, files => new Promise<void>(release => {
                if (signal.aborted) { release(); return; }
                held.current.push(release);
                setFetched(current => [...current, { files, release }].slice(-KEPT));
            // Without it the moving preview stays, marked as approximate, and the next pause tries again.
            })).then(result => { if (!result.ok) again(); }, again);
        }, SETTLE_MS);
        return () => clearTimeout(timer);
    }, [needed]);
    return sources;
}
