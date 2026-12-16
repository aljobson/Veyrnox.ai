'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { getSession, onSessionChange } from '../../lib/authClient.js';
import { gatewayFetch } from '../_lib/gateway.js';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { failedCreationCopy } from '../../../lib/i18n/createCopy.mjs';
import { failedJobCopy } from '../_lib/createErrors.js';
import { jobStateUi } from '../_lib/studioStates.js';
import { useStudioJobs } from '../_lib/useStudioJobs.js';
import { GeneratingProgress } from '../app/create/GeneratingProgress.js';
import { JobAssetPreview } from './JobAssetPreview.js';
import { Icon } from './Icon';

const secondary = 'vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-5 text-sm font-bold hover:border-vx-accent';

// A job can read as failed before its refund is on the ledger, and the job poll stops at failed. These few reads pick
// the refund up so the dialog stops saying it is still on the way.
const REFUND_WAITS_MS = [2000, 4000, 8000, 15000, 30000, 60000];
export function useRefundSettlement(jobId, pending) {
  const [refunded, setRefunded] = useState(false);
  useEffect(() => {
    if (!pending) return undefined;
    let live = true, timer = null, tries = 0;
    const next = () => {
      if (tries >= REFUND_WAITS_MS.length) return;
      timer = setTimeout(async () => {
        try {
          const job = await gatewayFetch(`/jobs/${encodeURIComponent(jobId)}`);
          if (live && job?.refunded === true) { setRefunded(true); return; }
        } catch { /* The next read tries again; the copy stays "on their way back". */ }
        if (live) next();
      }, REFUND_WAITS_MS[tries++]);
    };
    next();
    return () => { live = false; clearTimeout(timer); };
  }, [jobId, pending]);
  return refunded;
}

// One accepted template run, shown where it was started. It is mounted only while the dialog is open, so closing
// stops the polling here; the job itself carries on, and nothing on this path submits or charges.
function RunJob({ jobId, credits, provider, onSettled, onAgain, onUnreachable }) {
  const { t, locale } = useI18n();
  const { jobs, startJobs } = useStudioJobs({ onUnreachable });
  const [ratio, setRatio] = useState(9 / 16);
  useEffect(() => { startJobs({ job_id: jobId, state: 'queued', credits, model_id: 'catalog-template' }); }, [jobId, credits, startJobs]);
  const read = jobs[0] || { job_id: jobId, state: 'queued' };
  const refunded = useRefundSettlement(jobId, read.state === 'failed' && read.refunded !== true);
  const job = refunded ? { ...read, refunded: true } : read;
  const failed = job.state === 'failed';
  const done = job.state === 'succeeded';
  useEffect(() => { if (failed || done) onSettled(); }, [failed, done, onSettled]);
  const resize = event => {
    const video = event.currentTarget;
    if (video.videoWidth && video.videoHeight) setRatio(video.videoWidth / video.videoHeight);
  };
  return <>
    <p role="status" className={`font-vx-mono text-xs font-bold tracking-[0.14em] ${failed ? 'text-vx-danger' : 'text-vx-accent'}`}>
      <Icon name={jobStateUi(job).icon} size={12} className="inline-block align-[-1px]" /> {tOr(t, `app.library.status.${failed && job.refunded !== true ? 'failed_pending' : job.state}`, jobStateUi(job).label)}
    </p>
    {done ? <div className="relative mx-auto mt-4 overflow-hidden rounded-xl bg-vx-panel" style={{ aspectRatio: ratio, width: `min(100%, ${50 * ratio}vh)` }}>
      <JobAssetPreview job={job} onLoadedMetadata={resize} />
    </div> : failed ? <>
      <p className="mt-3 text-sm text-vx-fg-body">{failedCreationCopy(t, locale, job, failedJobCopy(job))}</p>
      <button type="button" onClick={onAgain} className={`${secondary} mt-4`}>{t('recovery.retry')}</button>
    </> : <div className="mt-3 text-center">
      <p className="text-sm font-bold">{t('app.templates.submitted')}</p>
      <GeneratingProgress jobId={jobId} />
      {provider === 'kling' ? <p data-testid="template-kling-wait" className="mt-3 text-xs text-vx-fg-muted">{t('app.templates.klingWait')}</p>
        : <p className="mt-3 text-xs text-vx-fg-muted">{t('app.create.keepRunning')}</p>}
    </div>}
  </>;
}

export function TemplateRunResult({ jobId, credits, owner, provider, onSettled, onAgain }) {
  const { t } = useI18n();
  const [unreachable, setUnreachable] = useState(false);
  // A new attempt remounts the reader, which restarts its polling for the same job.
  const [attempt, setAttempt] = useState(0);
  const lost = useCallback(() => setUnreachable(true), []);
  // An expired session empties the reader. Signing back in mounts a new one; another account gets none.
  const [user, setUser] = useState(() => getSession()?.user?.id);
  useEffect(() => onSessionChange(session => setUser(session?.user?.id)), []);
  return <div className="mt-6 rounded-xl bg-vx-base p-4" data-template-run={jobId}>
    {user === owner && <RunJob key={`${jobId}:${attempt}`} jobId={jobId} credits={credits} provider={provider} onSettled={onSettled} onAgain={onAgain} onUnreachable={lost} />}
    {unreachable && <div role="alert" className="mt-4">
      <p className="text-sm text-vx-danger">{t('public.jobs.resultUnconfirmed')}</p>
      <button type="button" onClick={() => { setUnreachable(false); setAttempt(value => value + 1); }} className={`${secondary} mt-3`}>{t('presets.swap.check')}</button>
    </div>}
    <Link href="/app/library" className="vx-press mt-4 inline-flex min-h-11 items-center rounded-full bg-vx-accent px-5 text-sm font-bold text-vx-accent-ink">{t('app.templates.viewLibrary')}</Link>
  </div>;
}
