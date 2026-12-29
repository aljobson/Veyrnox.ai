import { useAnnouncement } from '../../lib/useAnnouncement';
import { t } from '../../lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { canvasOf, framesIn, timelineOf, type Timeline } from '../../lib/nativeEditorModel';
import type { BestCutPlan } from '../../lib/bestCutPlan';
import type { useFullEditorSession } from './useFullEditorSession';
import { BestCutSheet } from './BestCutSheet';
import { BestCutResult } from './BestCutResult';
import { useBestCutAvailability } from './useBestCutAvailability';
type Session = ReturnType<typeof useFullEditorSession>;
export function useBestCutEditor(session: Session, projectId: string, autoOpen: boolean) {
    const router = useRouter();
    const { quote } = useBestCutAvailability(session.api);
    const [open, setOpen] = useState(false), [revisionMode, setRevisionMode] = useState<'shorter' | 'educational' | 'vlog'>(), [comparison, setComparison] = useState<{ token: symbol; event: number; owner: string | undefined; project: string; before: Timeline; plan: BestCutPlan | null; captionsOmitted?: boolean; refunded?: number } | null>(null);
    const [focused, setFocused] = useState(false);
    const pendingFocus = useRef(false);
    const focusPlay = () => {
        const pending = pendingFocus.current;
        pendingFocus.current = false;
        return pending;
    };
    const [refund, setRefund] = useState<number>();
    const active = useRef<symbol | null>(null);
    const opened = useRef(false), captured = useRef<{ revision: number; owner: string | undefined } | null>(null);
    const launch = useCallback((mode?: 'shorter' | 'educational' | 'vlog') => { captured.current = { revision: session.getEditRevision(true), owner: getCacheUser() }; session.setPlaying(false); setRevisionMode(mode); setOpen(true); }, [session]);
    useEffect(() => { if (autoOpen && quote && session.document && session.sync.draftDecided && !session.sync.sheet && !opened.current) { opened.current = true; launch(); } }, [autoOpen, quote, session.document, session.sync.draftDecided, session.sync.sheet, launch]);
    useEffect(() => {
        const clear = () => { captured.current = null; active.current = null; setOpen(false); setComparison(null); setRefund(undefined); };
        const off = subscribeCacheUser(clear);
        return () => { captured.current = null; active.current = null; off(); };
    }, [projectId]);
    // After Undo the document equals the 'before' snapshot: the comparison would be meaningless, so it goes away.
    const after = session.document ? timelineOf(session.document.timeline) : null;
    const request = captured.current;
    const valid = () => comparison && comparison.project === projectId && comparison.owner === getCacheUser()
        && active.current === comparison.token && session.undoToken() === comparison.token;
    const applied = comparison && valid() ? comparison : null;
    const amount = applied?.refunded;
    const receipt = amount && amount > 0 ? amount === 1 ? t('bestCut.oneRefund') : t('bestCut.refunded', { n: amount }) : '';
    useAnnouncement(applied ? [t('editorParity.aiEditApplied'), receipt].filter(Boolean).join('. ') : null,
        { everywhere: true, eventKey: applied?.event });
    const undo = () => {
        if (!comparison || active.current !== comparison.token) return;
        if (!valid() || !session.sync.live() || session.sync.replacing) {
            session.setProblem(t('bestCut.changedUndo'));
            return;
        }
        session.setPlaying(false);
        session.travel('undo', comparison.token);
        if (session.undoToken() === comparison.token) return;
        active.current = null;
        setComparison(null);
        session.setFrame(0);
        setRefund(comparison.refunded);
        pendingFocus.current = true;
    };
    return {
        available: !!quote, launch, refund, focusPlay, focused, review: () => { session.setPlaying(false); setFocused(true); },
        result: comparison && after && valid() && !session.sync.replacing ? <BestCutResult onBack={() => setFocused(false)} onUndo={undo} onOpen={() => session.setPlaying(false)} onCreateAnother={instruction => { setFocused(false); launch(instruction); }} problem={session.problem} saveError={session.sync.saveError}
            before={comparison.before} after={{ ...after, aspect: canvasOf(session.document?.canvas).aspect_ratio }} plan={comparison.plan} captionsOmitted={comparison.captionsOmitted} refunded={comparison.refunded} api={session.api} uris={session.localMediaUris} /> : null,
        sheet: open ? <BestCutSheet canvasAspect={canvasOf(session.document?.canvas).aspect_ratio} api={session.api} projectId={projectId} quote={quote}
            timeline={after ?? undefined} localMediaUris={session.localMediaUris} revisionMode={revisionMode}
            onOpenBatch={() => { setOpen(false); router.push({ pathname: '/editor', params: { batch: '1' } }); }}
            onClose={() => { captured.current = null; setOpen(false); }} onApply={value => {
            if (!request || captured.current !== request) return { status: 'stale' };
            const current = session.currentDocument();
            if (!current || current.project_id !== projectId || !session.sync.live() || session.sync.replacing || captured.current?.owner !== getCacheUser()) return { status: 'not-live' };
            if (captured.current?.revision !== session.getEditRevision(true)) return { status: 'stale' };
            const currentTimeline = timelineOf(current.timeline);
            const before = framesIn(currentTimeline) === 0 ? value.before : currentTimeline;
            const historyBase = framesIn(currentTimeline) === 0 ? { ...current, schema_version: 3 as const, timeline: before } : undefined;
            const result = session.markDocument({ ...current, schema_version: 3, timeline: value.timeline,
                canvas: value.timeline.aspect === 'source' ? canvasOf(current.canvas) : { ...canvasOf(current.canvas), aspect_ratio: value.timeline.aspect } }, true, historyBase);
            if (result.status !== 'accepted') return result;
            session.setLocalMediaUris(uris => ({ ...uris, ...value.uris }));
            session.setPlaying(false); session.setFrame(0); session.setSelection(null); session.setSelections([]);
            const token = session.undoToken();
            captured.current = null;
            active.current = token;
            setRefund(undefined);
            setFocused(true);
            if (token) setComparison({ token, event: session.getEditRevision(), project: projectId, owner: request.owner,
                before: { ...before, aspect: canvasOf(current.canvas).aspect_ratio }, plan: value.plan, captionsOmitted: value.captionsOmitted, refunded: value.refunded });
            return result;
        }} /> : null,
    };
}
