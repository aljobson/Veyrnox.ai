'use client';
import { usePaidPress } from '../../_components/HardPaywallFlag';
import { PromptBox } from '../../_components/PromptBox';
import { useI18n } from '../../../../components/I18nProvider';
import { pluralKey, tOr } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { CreatePageLayout } from '../../_components/create/CreatePageLayout';
import { ControlPopover } from '../../_components/create/ControlPopover';
import { ControlSelect } from '../../_components/create/ControlSelect';
import { PricedCreateButton } from '../../_components/create/PricedCreateButton';
import { JobAssetPreview } from '../../_components/JobAssetPreview';
import { gatewayFetch, notifyBalanceChanged, GatewayError } from '../../_lib/gateway';
import { ERROR_COPY, failedJobCopy } from '../../_lib/createErrors';
import useVeyErrorMood from '../../_lib/useVeyErrorMood';
import { pushJobHistory, readJobHistory, jobsToWatch } from '../../_lib/jobHistory';
import { pickResumable } from '../../_lib/videoAgentResume';
import { takeAgentBrief, agentStories } from '../../_lib/motionBrief.js';
import { useStudioJobs } from '../../_lib/useStudioJobs';
import { jobStateUi } from '../../_lib/studioStates';
import { videoAgentBalanceState } from '../../_lib/authenticatedMedia';
import { normaliseNarration, MAX_NARRATION_LENGTH } from '../../../../lib/montageNarration.js';
import { Icon } from '../../_components/Icon';

// Video agent (ADR-0074): brief -> plan and price -> Approve -> one priced job.
// Open to every signed-in user since rollout step 9; the server flag AGENT_VIDEO_ENABLED is the switch.
const MODEL_ID = 'video-agent';
const ASPECTS = ['9:16', '16:9', '1:1'];
const MIN_BRIEF = 3;
const MAX_BRIEF = 500;

const BRIEF_TIPS = ['app.videoAgent.tip1', 'app.videoAgent.tip2', 'app.videoAgent.tip3', 'app.videoAgent.tip4'];
const UNREACHABLE = { code: 'poll_unreachable' };
const errorFor = (e) => (e instanceof GatewayError ? { code: e.code, retryAfter: e.retryAfter } : { code: 'internal' });

function AgentStories({ brief, apply, locked }) {
  const { t } = useI18n();
  const [selected,setSelected] = useState(agentStories.find(item=>item.brief===brief)?.id || agentStories[0].id);
  const story = agentStories.find(item=>item.id===selected);
  const canFill = !brief.trim() || agentStories.some(item=>item.brief===brief);
  const storyLink = '/app/templates?collection=stories&stories=1#motion-templates';
  return <section className="mb-4 space-y-2 rounded-xl border border-vx-border p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{t('app.chat.skill.storyboard.name')}</strong>
      <Link href={storyLink} prefetch={false} target="_blank" rel="noopener" className="text-vx-accent underline">{t('app.templates.title')}</Link>
    </div>
    <select className="min-h-11 w-full rounded-lg border border-vx-border bg-vx-base px-3"
      aria-label={t('app.editor.sheet.style')} value={selected} onChange={event=>setSelected(event.target.value)}>
      {agentStories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    <p className="text-vx-fg-body">{story.brief}</p>
    <div className="flex flex-wrap items-center gap-x-4">
      {canFill && <button type="button" className="min-h-11 font-semibold text-vx-accent disabled:opacity-50"
        disabled={locked || story.brief===brief} onClick={()=>apply(story.brief)}>{t('app.editor.simple.usePrompt')}</button>}
      <Link className="inline-flex min-h-11 items-center underline" href={story.href} prefetch={false}
        target="_blank" rel="noopener">{t('app.music.video.detail.shots')}</Link>
    </div>
  </section>;
}

export default function VideoAgent() {
  const guard = usePaidPress();
  const { t, locale } = useI18n();
  const number = value => locale === 'en' ? String(value) : value.toLocaleString(localeTag(locale));
  const [balance, setBalance] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [brief, setBrief] = useState('');
  const [aspect, setAspect] = useState('9:16');
  const [plan, setPlan] = useState(null); // { plan_id, idempotency_key, plan, credits, expires_at, brief, aspect }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useVeyErrorMood(error?.code);
  const [narrationText, setNarrationText] = useState('');
  const [approving, setApproving] = useState(false);
  const [hasPlanned, setHasPlanned] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inFlight = useRef(false);
  const approvalAttempt = useRef(null);
  const balanceRequest = useRef(0);
  const draftVersion = useRef(0);
  const mounted = useRef(true);
  const { jobs, startJobs, generating } = useStudioJobs({ onUnreachable: () => setError(UNREACHABLE) });
  const job = jobs[0];

  const refreshBalance = useCallback(async () => {
    const request = ++balanceRequest.current;
    setBalanceLoading(true);
    try {
      const next = await gatewayFetch('/balance', { signal: AbortSignal.timeout(15000) });
      if (request === balanceRequest.current) setBalance(next.balance);
    }
    catch { if (request === balanceRequest.current) setBalance(null); }
    finally { if (request === balanceRequest.current) setBalanceLoading(false); }
  }, []);
  useEffect(() => {
    refreshBalance();
    const onVisible = () => { if (document.visibilityState === 'visible') refreshBalance(); };
    window.addEventListener('veyrnox:balance-changed', refreshBalance);
    window.addEventListener('focus', refreshBalance);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      balanceRequest.current += 1;
      window.removeEventListener('veyrnox:balance-changed', refreshBalance);
      window.removeEventListener('focus', refreshBalance);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshBalance]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; draftVersion.current += 1; };
  }, []);

  // After a reload, pick the run in flight back up: the job history in this browser knows it was started.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    queueMicrotask(() => {
      if (!mounted.current) return;
      const draft = takeAgentBrief();
      if (draft) { setBrief(draft.brief); setAspect(draft.aspect); }
    });
    const pending = pickResumable(jobsToWatch(readJobHistory()), MODEL_ID);
    if (pending) startJobs(pending);
  }, [startJobs]);

  const briefOk = brief.trim().length >= MIN_BRIEF && brief.trim().length <= MAX_BRIEF;
  const narration = normaliseNarration(narrationText);
  const expired = plan && now / 1000 > plan.expires_at;
  useEffect(() => {
    if (!plan) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, plan.expires_at * 1000 - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [plan]);
  const balanceState = plan ? videoAgentBalanceState(balanceLoading ? null : balance, plan.credits) : 'unavailable';
  const cannotAfford = plan && balanceState !== 'ready';
  const stalePlan = plan && (plan.brief !== brief.trim() || plan.aspect !== aspect || (plan.narrationText || '') !== narration.text);

  function editDraft(setValue, value) {
    draftVersion.current += 1;
    setValue(value); setPlan(null); setError(null);
  }

  async function onPlan() {
    if (inFlight.current || !briefOk || !narration.ok) return;
    inFlight.current = true;
    const requestVersion = ++draftVersion.current;
    setBusy(true); setHasPlanned(true); setError(null); setPlan(null);
    try {
      const body = { brief: brief.trim(), aspect_ratio: aspect, ...(narration.text ? { narration_text: narration.text } : {}) };
      const p = await gatewayFetch('/montage/plan', { method: 'POST', body: JSON.stringify(body) });
      if (!mounted.current || requestVersion !== draftVersion.current) return;
      if (narration.text && (p.narration_text !== narration.text || p.plan?.narration_supported !== true)) throw new GatewayError(t('app.videoAgent.errorFallback'), { code: 'narration_unavailable' });
      setPlan({ ...p, brief: body.brief, aspect: body.aspect_ratio, narrationText: narration.text, draftVersion: requestVersion });
    } catch (e) {
      if (mounted.current && requestVersion === draftVersion.current) setError(errorFor(e));
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }

  // Approve sends exactly what was planned, under the key the plan names, so a
  // double click or a retry is a replay of one job, never a second run.
  async function onApprove() {
    if (inFlight.current || !plan || expired || cannotAfford || stalePlan || !narration.ok || plan.draftVersion !== draftVersion.current) return;
    inFlight.current = true;
    setBusy(true); setApproving(true); setError(null);
    try {
      const inputs = { brief: plan.brief, plan_id: plan.plan_id, aspect_ratio: plan.aspect, ...(plan.narrationText ? { narration_text: plan.narrationText } : {}) };
      const recovering = approvalAttempt.current === plan; approvalAttempt.current = plan;
      const sent = await gatewayFetch('/generations', {
        method: 'POST',
        body: JSON.stringify({ model_id: MODEL_ID, idempotency_key: plan.idempotency_key, inputs }),
      });
      startJobs({ job_id: sent.job_id, state: 'queued', credits: plan.credits, model_id: MODEL_ID });
      pushJobHistory({ idempotent: sent.idempotent, recovering, job_id: sent.job_id, model_id: MODEL_ID, credits: plan.credits, prompt: plan.brief.slice(0, 60), name: plan.brief.slice(0, 40) });
      if (sent.balance_after != null) setBalance(sent.balance_after);
      notifyBalanceChanged();
      setPlan(null);
    } catch (e) {
      if (e instanceof GatewayError && e.status < 500 && ['plan_price_changed', 'plan_expired', 'plan_invalid', 'plan_mismatch', 'plan_key_mismatch'].includes(e.code)) setPlan(null);
      setError(errorFor(e));
    } finally { inFlight.current = false; setBusy(false); setApproving(false); }
  }

  return (
    <div className="min-h-dvh">
      <AppNav balance={balance} active="agent" />
      <Main>
        <CreatePageLayout title={t('app.videoAgent.title')} balance={balance} results={job && (
          <div className={`mt-4 relative rounded-2xl border border-vx-border bg-vx-panel overflow-hidden ${generating ? 'vx-shimmer' : ''}`} style={{ aspectRatio: aspect.replace(':', '/') }}>
            {(job?.asset_url || job?.state === 'succeeded') ? <JobAssetPreview job={job} /> : (
              <div className="absolute inset-0 flex items-center justify-center text-center px-6">
                <div>
                  <div className={`font-vx-mono text-[11px] tracking-[0.14em] ${job.state === 'failed' ? 'text-vx-danger' : 'text-vx-accent'}`}>
                    <Icon name={jobStateUi(job).icon} size={20} className="inline-block align-[-1px]" /> {tOr(t, `app.library.status.${job.state === 'failed' && job.refunded !== true ? 'failed_pending' : job.state}`, jobStateUi(job).label)}
                  </div>
                  {job.state === 'failed'
                    ? <div className="mt-2 text-sm text-vx-fg-body">{failedJobCopy(job)}</div>
                    : <div className="mt-2 text-xs text-vx-fg-muted">{t("app.videoAgent.waiting")}</div>}
                </div>
              </div>
            )}
          </div>
        )}>
          <div className="rounded-2xl border border-vx-border bg-vx-panel p-4">
            <label htmlFor="brief" className="text-xs font-semibold text-vx-fg-muted">{t('app.videoAgent.brief')}</label>
            <PromptBox enhance autoSize id="brief" aria-label={t('app.videoAgent.brief')} data-testid="agent-brief" rows={3} maxLength={MAX_BRIEF} value={brief} disabled={approving || generating}
              onChange={e => editDraft(setBrief, e.target.value)} placeholder={t('app.videoAgent.briefPlaceholder')} />
            <label htmlFor="narration-text" className="mt-2 block text-sm font-bold">{t('app.videoAgent.narration')}</label>
            <PromptBox autoSize id="narration-text" aria-label={t('app.videoAgent.narration')} data-testid="agent-narration" rows={2} maxLength={MAX_NARRATION_LENGTH} value={narrationText}
              disabled={approving || generating} onChange={e => editDraft(setNarrationText, e.target.value)} aria-describedby="narration-help" placeholder={t('app.videoAgent.narrationPlaceholder')} />
            <p id="narration-help" data-testid="agent-narration-help" className="mt-2 text-xs text-vx-fg-muted">{t('app.videoAgent.narrationHelpShort')}</p>
            {!narration.ok && <p role="alert" className="mt-2 text-xs text-vx-danger">{t('app.videoAgent.narrationLimit')}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <ControlPopover closeLabel={t('create.oneScreen.close')} icon="frameCorners" label={t('label.Aspect ratio')} value={aspect}>
                <ControlSelect label={t('label.Aspect ratio')} options={ASPECTS} value={aspect} disabled={approving || generating} onChange={a => editDraft(setAspect, a)} />
              </ControlPopover>
              <ControlPopover closeLabel={t('create.oneScreen.close')} icon="sliders" label={t('create.oneScreen.more')} wide>
                <AgentStories brief={brief} locked={busy || approving || generating}
                  apply={text=>editDraft(setBrief,text)} />
                <ul className="list-disc space-y-2 ps-4 text-sm text-vx-fg-body">{BRIEF_TIPS.map(key => <li key={key}>{t(key)}</li>)}</ul>
                <p className="mt-3 text-xs text-vx-fg-muted">{t('app.videoAgent.freePlanning')}</p>
                <p className="mt-3 text-xs text-vx-fg-muted">{t('app.videoAgent.narrationHelp')}</p>
              </ControlPopover>
            </div>
          </div>
        {error && (
          <div data-testid="agent-error" role="alert" className="text-xs text-vx-danger">
            {tOr(t, `app.create.error.${error.code}`, ERROR_COPY[error.code] || t('app.videoAgent.errorFallback'))}
            {error.retryAfter ? t('app.videoAgent.retry', { count: number(error.retryAfter) }) : ''}
          </div>
        )}

        {plan && (
          <div role="status" className="space-y-1 text-xs">
            <p className="text-xs text-vx-fg-body whitespace-pre-line">{plan.plan.summary || t("app.videoAgent.planFallback")}</p>
            {plan.plan.seconds && <p className="mt-1 text-xs text-vx-fg-muted">{t(pluralKey(t, locale, 'app.videoAgent.seconds', plan.plan.seconds), { count: number(plan.plan.seconds), aspect: plan.aspect })}</p>}
            {plan.narrationText && <section data-testid="agent-narration-preview" aria-label={t("app.videoAgent.approvedNarration")} className="max-h-24 overflow-y-auto rounded-xl border border-vx-border p-2">
              <h2 className="text-sm font-bold">{t("app.videoAgent.narrationToSpeak")}</h2>
              <p className="whitespace-pre-wrap break-words text-xs">{plan.narrationText}</p>
              <p className="text-xs text-vx-fg-muted">{t("app.videoAgent.reviewNarration")}</p>
            </section>}
            {expired ? <p className="text-xs text-vx-danger">{tOr(t, 'app.create.error.plan_expired', ERROR_COPY.plan_expired)}</p>
              : stalePlan ? <p className="text-xs text-vx-danger">{tOr(t, 'app.create.error.plan_mismatch', ERROR_COPY.plan_mismatch)}</p> : <>
              {balanceState === 'unavailable' && <div className="text-xs text-vx-fg-muted">
                <p data-testid="agent-balance-status" role="status">{balanceLoading ? t("app.videoAgent.checkingBalance") : t("app.videoAgent.balanceUnavailable")}</p>
                <button type="button" disabled={balanceLoading || busy} data-testid="agent-retry-balance" onClick={refreshBalance} className="min-h-11 text-vx-accent underline focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-40">{t("app.videoAgent.retryBalance")}</button>
              </div>}
              {balanceState === 'insufficient' && <div className="text-xs">
                <p id="agent-shortfall" data-testid="agent-shortfall" className="text-vx-fg">{t('app.b90.need', { have: number(balance), cost: number(plan.credits), short: number(plan.credits - balance) })}</p>
                <Link href="/app/credits" className="mt-2 inline-flex min-h-11 items-center font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">{t("app.videoAgent.compare")}</Link>
              </div>}
              <p className="text-xs text-vx-fg-muted">{t("app.videoAgent.refund")}</p>
            </>}
          </div>
        )}


          {plan && !stalePlan && !expired
            ? <PricedCreateButton testId="agent-approve" label={t('app.b90.create')} creditsText={expired ? undefined : t(pluralKey(t, locale, 'app.create.credits', plan.credits), { count: number(plan.credits) })} busy={busy} disabled={busy || expired || balanceLoading || balance == null || balanceState === 'insufficient' || stalePlan || !narration.ok} describedBy={balanceState === 'insufficient' ? 'agent-shortfall' : undefined} onPress={guard({ kind: 'agent', price: plan.credits, balance }, onApprove)} />
            : <PricedCreateButton testId="agent-plan" nonPayment label={hasPlanned ? t('app.videoAgent.replan') : t('app.videoAgent.makePlan')} busyText={busy ? t('app.videoAgent.planning') : undefined} busy={busy} disabled={!briefOk || !narration.ok || busy || generating} onPress={onPlan} />}
        </CreatePageLayout>
      </Main>
    </div>
  );
}
