'use client';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { jobStateUi, SLOW_MODEL_WAIT } from '../../_lib/studioStates';
import { failedCreationCopy } from '../../../../lib/i18n/createCopy.mjs';
import { failedJobCopy } from '../../_lib/createErrors';
import { SmartCutShapeHint } from '../../_components/SmartCutShapeHint';
import { FirstGoalCard } from '../../_components/FirstGoalCard';
import { StudioJobGrid } from '../../_components/StudioJobGrid';
import { CreateArtwork } from '../../_components/CreateArtwork';
import { JobAssetPreview } from '../../_components/JobAssetPreview';
import { Icon } from '../../_components/Icon';
import { GeneratingProgress } from './GeneratingProgress';

export function CreateResults({
    accountEpoch, jobs, hasJobs, oddlingTransfer, presetParam, activeTemplate, keptTemplate, swapId, pickGoal, setPrompt,
    resultAspect, generating, showArtwork, model, job, t, resultModelName, locale, likenessRejected, frameFallback, setError,
    chooseModel
}) {
  const showFirstGoal = !hasJobs && !showArtwork && !oddlingTransfer && !presetParam && !activeTemplate && !keptTemplate && swapId === null;
  const preview = <>{jobs.length > 1 ? <div className="overflow-x-auto [&>div]:flex [&>div]:gap-4 [&>div>div]:min-w-64 lg:[&>div]:grid lg:[&>div>div]:min-w-0"><StudioJobGrid jobs={jobs} aspect={resultAspect} /></div> : (
            <div
              className={`relative max-h-[40svh] lg:max-h-none rounded-2xl border border-vx-border bg-vx-panel overflow-hidden ${generating ? 'vx-shimmer' : ''}`}
              style={showArtwork ? undefined : { aspectRatio: resultAspect.replace(':', '/') }}
            >
              {showArtwork ? <CreateArtwork kind={model.kind} className="h-44 lg:h-72" /> : (job?.asset_url || job?.state === 'succeeded') ? (
                <JobAssetPreview job={job} />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  {generating ? (
                    <div className="text-center">
                      <div className="font-vx-mono text-[11px] tracking-[0.14em] text-vx-accent">
                        <Icon name="dot" size={10} className="inline-block align-[1px]" /> {tOr(t, `app.library.status.${job.state === 'failed' && job.refunded !== true ? 'failed_pending' : job.state}`, jobStateUi(job).label)} · {resultModelName.toUpperCase()}
                      </div>
                      <GeneratingProgress jobId={job.job_id} />
                      {SLOW_MODEL_WAIT[job?.model_id] && (
                        <div className="text-xs text-vx-fg-body mt-2">{tOr(t, `app.data.wait.${job.model_id}`, SLOW_MODEL_WAIT[job.model_id])}</div>
                      )}
                      <div className="text-xs text-vx-fg-muted mt-2">{t("app.create.keepRunning")}</div>
                    </div>
                  ) : job?.state === 'failed' ? (
                    <div className="text-center max-w-md px-6">
                      <div className="font-vx-mono text-[11px] tracking-[0.14em] text-vx-danger">
                        <Icon name="close" size={12} className="inline-block align-middle" /> {tOr(t, `app.library.status.${job.state === 'failed' && job.refunded !== true ? 'failed_pending' : job.state}`, jobStateUi(job).label)}
                      </div>
                      <div className="mt-2 text-sm text-vx-fg-body">
                        {failedCreationCopy(t, locale, job, failedJobCopy(job))}
                      </div>
                      {likenessRejected && frameFallback && (
                        <button type="button" data-testid="create-switch-to-frame-model" onClick={() => { setError(null); chooseModel(frameFallback.id); }}
                          className="mt-3 min-h-11 rounded-full border border-vx-border px-4 py-2 font-vx-mono text-[11px] font-bold text-vx-accent hover:bg-vx-accent/10">
                          {t('app.create.referenceLikenessSwitch')}</button>
                      )}
                    </div>
                  ) : (
                    <div className="text-center">
                      <div className="w-16 h-16 rounded-full border border-vx-border/60 flex items-center justify-center mx-auto opacity-70">
                        <Icon name="image" size={20} />
                      </div>
                      <div className="mt-3 text-sm text-vx-fg-muted">{t("app.create.promptOrPreset")}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}</>;
  return (<>          <div data-assistant-target="create.result" className="scroll-mt-24">
    <SmartCutShapeHint actor={accountEpoch} jobs={jobs} />
    {showFirstGoal ? <FirstGoalCard neutral fallback={preview} onPick={pickGoal} onExample={setPrompt} /> : preview}
  </div></>);
}
