'use client';
import { usePaidPress, useOfferBalance } from './HardPaywallFlag';
import { useCallback, useRef, useState } from 'react';
import { getSession } from '../../lib/authClient.js';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../_lib/gateway.js';
import { pushJobHistory } from '../_lib/jobHistory.js';
import { uploadSourceFile } from '../_lib/uploadSourceFile.js';
import { crunSubjectCopyKeys } from '../../../lib/crunTemplateSubject.js';
import { Icon } from './Icon';
import { Modal } from './Modal.js';
import { TemplateRunResult } from './TemplateRunResult.js';

export function CatalogTemplateRun({ item, provider, runs, t }) {
  const guard = usePaidPress();
  const [open, setOpen] = useState(false);
  const balance = useOfferBalance(open);
  const [files, setFiles] = useState([]);
  const [resolution, setResolution] = useState(item.prices?.[0]?.resolution || '');
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const inFlight = useRef(false);
  // A submission with no answer may have been accepted. Its key, uploads and form values are kept beside the runs, so
  // sending the same request again, even after closing the dialog, is a replay and not a second charge.
  const attemptId = `attempt:${item.catalogId}`;
  // The owner is read after a send, never before: a send can restore an expired session on its way out.
  const ownAttempt = () => {
    const attempt = runs.get(attemptId);
    const user = getSession()?.user?.id;
    return attempt && (!attempt.owner || !user || attempt.owner === user) ? attempt : null;
  };
  const choice = item.prices?.find(entry => entry.resolution === resolution);
  const credits = choice?.credits ?? item.credits;
  const min = Number.isInteger(item.minInputCount) && item.minInputCount >= 0 ? item.minInputCount : item.inputCount || 1;
  const max = Number.isInteger(item.maxInputCount) && item.maxInputCount >= min ? item.maxInputCount : item.inputCount || 1;
  const guidance = [item.inputRequirement, ...(item.requirements || [])
    .filter(part => /recommended image types|image count|attention/i.test(part.label))
    .map(part => `${part.label}: ${part.value}`)].filter(Boolean).slice(0, 3);
  const subject = crunSubjectCopyKeys(item.subjectCategory, { min, max });
  const ready = Number.isInteger(credits) && files.length >= min && files.length <= max && (files.length === 0 || consent) && !sending;
  // A run that is still going is what the dialog shows when it is opened again. A finished or failed one is let go.
  const openDialog = () => {
    const run = runs.get(item.catalogId);
    setSubmitted(run && run.owner === getSession()?.user?.id ? run : null);
    const attempt = ownAttempt();
    if (attempt?.unknown) { setFiles(attempt.files); setResolution(attempt.resolution); setUnconfirmed(true); }
    setOpen(true);
  };
  const close = () => { if (!sending) { if (submitted && runs.get(item.catalogId)?.settled) runs.delete(item.catalogId); setOpen(false); setFiles([]); setConsent(false); setError(''); setUnconfirmed(false); setSubmitted(null); } };
  const settled = useCallback(() => { const run = runs.get(item.catalogId); if (run) runs.set(item.catalogId, { ...run, settled: true }); }, [runs, item.catalogId]);
  const again = () => { runs.delete(item.catalogId); setSubmitted(null); setFiles([]); setConsent(false); };
  async function submit() {
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setSending(true); setError('');
    try {
      const signature = JSON.stringify([resolution, credits, files.map(file => [file.name, file.size, file.lastModified])]);
      let attempt = ownAttempt();
      if (attempt?.signature !== signature) {
        const source_keys = [];
        for (const file of files) source_keys.push({ slot: 'image', key: await uploadSourceFile(file) });
        attempt = { signature, key: makeIdempotencyKey(), source_keys, files, resolution };
        runs.set(attemptId, attempt);
      }
      const { source_keys } = attempt;
      const result = await gatewayFetch('/generations', { method: 'POST', body: JSON.stringify({
        model_id: 'catalog-template', idempotency_key: attempt.key, inputs: {}, source_keys, consent: files.length > 0,
        confirmed_credits: credits, catalog_template: { provider, catalog_id: item.catalogId, ...(resolution ? { resolution } : {}) },
      }) });
      const run = { jobId: result.job_id, credits, owner: getSession()?.user?.id };
      runs.set(item.catalogId, run);
      runs.delete(attemptId);
      setSubmitted(run); setFiles([]); setConsent(false); setUnconfirmed(false);
      // The site-wide watcher and progress bar read this, so a closed dialog still hears the outcome.
      // The key is local to this attempt, so a replay is a recovery: its completion still gets announced.
      pushJobHistory({ idempotent: result.idempotent, recovering: result.idempotent, job_id: result.job_id, model_id: 'catalog-template', credits, name: item.name });
      notifyBalanceChanged();
    } catch (cause) {
      // No answer, or a server error, leaves the outcome unknown. A later refusal does not settle it: the server can
      // refuse a replay (spent uploads) for a job it already accepted. Only a first, clear refusal starts fresh.
      const attempt = runs.get(attemptId);
      if (attempt) {
        const unknown = attempt.unknown || !cause?.status || cause.status >= 500 || cause.status === 408 || cause.status === 409;
        if (!unknown && cause.status >= 400 && ![401, 429].includes(cause.status)) runs.delete(attemptId);
        else runs.set(attemptId, { ...attempt, unknown, owner: getSession()?.user?.id || attempt.owner });
        setUnconfirmed(unknown);
      }
      setError(cause?.code === 'credit_confirmation_mismatch' ? t('app.templates.priceChanged') : t('app.templates.runFailed'));
    } finally { inFlight.current = false; setSending(false); }
  }
  return <>
    <button type="button" onClick={openDialog} className="vx-press inline-flex min-h-11 items-center rounded-full bg-vx-accent px-4 text-sm font-extrabold text-vx-accent-ink">{t('app.templates.useTemplate')}</button>
    {open && <Modal onCancel={close} aria-labelledby={`run-${item.catalogId}`} className="items-center justify-center p-4">
      <section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div><h3 id={`run-${item.catalogId}`} className="text-xl font-black">{item.name}</h3><p className="mt-1 text-sm font-bold text-vx-money">{t('app.templates.price', { count: submitted?.credits ?? credits })}</p></div><button type="button" disabled={sending} onClick={close} aria-label={t('app.templates.close')} className="min-h-11 min-w-11 text-xl">×</button></div>
        {submitted ? <TemplateRunResult jobId={submitted.jobId} credits={submitted.credits} owner={submitted.owner} provider={provider} onSettled={settled} onAgain={again} /> : <>
          {item.prices?.length > 0 && <fieldset className="mt-6"><legend className="text-sm font-bold">{t('app.templates.resolution')}</legend><div className="mt-2 flex flex-wrap gap-2">{item.prices.map(entry => <button key={entry.resolution} type="button" aria-pressed={resolution === entry.resolution} onClick={() => setResolution(entry.resolution)} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold aria-pressed:border-vx-accent aria-pressed:bg-vx-accent aria-pressed:text-vx-accent-ink">{entry.resolution} · {entry.credits}</button>)}</div></fieldset>}
          {max > 0 ? <><section data-testid="template-subject-guide" data-subject={subject.subject} aria-labelledby={`how-${item.catalogId}`} className="mt-6 rounded-xl bg-vx-base p-4 text-sm leading-6">
            <h4 id={`how-${item.catalogId}`} className="font-black">{t('app.templates.subject.howTo')}</h4>
            {subject.petOnly && <div role="note" data-testid="template-pet-warning" className="mt-3 flex gap-3 rounded-xl border border-vx-warn/60 bg-vx-warn/[0.12] p-3 text-vx-fg">
              <Icon name="warning" size={20} className="mt-0.5 text-vx-warn" />
              <div><p className="font-black">{t('app.templates.subject.petWarningTitle')}</p><p className="mt-1 text-vx-fg-body">{t('app.templates.subject.petWarningBody')}</p></div>
            </div>}
            <p className="mt-2 text-vx-fg-body">{t(subject.guide)}</p>
            <p className="mt-2 font-bold">{t('app.templates.imageOrderHelp')}</p>{guidance.map((line, index) => <p key={`${index}:${line}`} className="mt-1 text-vx-fg-muted">{line}</p>)}
          </section><label className="mt-6 block text-sm font-bold">{t('app.templates.chooseImages', { min, max })}<input type="file" multiple={max > 1} accept="image/jpeg,image/png,image/webp" onChange={event => setFiles(Array.from(event.target.files || []).slice(0, max))} className="mt-2 block min-h-11 w-full rounded-xl border border-vx-field bg-vx-base p-3 text-sm" /></label>
          <p className="mt-2 text-xs text-vx-fg-muted">{t('app.templates.imagesSelected', { count: files.length, max })}</p>
          <label className="mt-5 flex items-start gap-3 text-sm leading-6"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-1 h-5 w-5" /><span>{t('app.templates.rightsConsent')}</span></label></> : <p className="mt-6 text-sm text-vx-fg-body">{t('app.templates.noImagesRequired')}</p>}
          {unconfirmed ? <div role="alert" className="mt-4 text-sm"><p className="text-vx-danger">{t('public.jobs.resultUnconfirmed')}</p><a href="/app/library" className="mt-2 inline-flex min-h-11 items-center font-bold text-vx-accent underline">{t('app.templates.viewLibrary')}</a></div>
            : error && <p role="alert" className="mt-4 text-sm text-vx-danger">{error}</p>}
          {provider === 'kling' && <p data-testid="template-kling-wait" className="mt-5 text-xs leading-5 text-vx-fg-muted">{t('app.templates.klingWait')}</p>}
          <button type="button" disabled={!ready} onClick={guard({ kind: 'video', balance, price: credits }, submit)} className="vx-press mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-vx-accent px-5 text-sm font-extrabold text-vx-accent-ink disabled:opacity-50">{sending ? t('app.templates.submitting') : t('app.templates.generateFor', { count: credits })}</button>
        </>}
      </section>
    </Modal>}
  </>;
}
