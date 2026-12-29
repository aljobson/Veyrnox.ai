'use client';
import { usePaidPress } from '../../_components/HardPaywallFlag';

import { useI18n } from '../../../../components/I18nProvider';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { SPEECH_MODEL_IDS } from '../../../../lib/speechInputs.js';
import { QwenSpeechControls } from '../../_components/QwenSpeechControls';
import { PromptBox } from '../../_components/PromptBox';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { getStoredUserId } from '../../../lib/authClient.js';
import { AppNav } from '../../_components/NavBar';
import { CreatePageLayout } from '../../_components/create/CreatePageLayout';
import { ControlPopover } from '../../_components/create/ControlPopover';
import { ControlSelect } from '../../_components/create/ControlSelect';
import { PricedCreateButton } from '../../_components/create/PricedCreateButton';
import { Chip } from '../../_components/Chip';
import { JobAssetPreview } from '../../_components/JobAssetPreview';
import { DownloadAsset } from '../../_components/DownloadAsset';
import { OutputFileDisclosure } from '../../_components/OutputFileDisclosure';
import { SaveToAudioShelfButton } from '../../_components/SaveToAudioShelfButton';
import { TextToSpeechControls } from '../../_components/TextToSpeechControls';
import { VoiceRecipeLibrary } from '../../_components/VoiceRecipeLibrary';
import { ERROR_COPY, failedJobCopy } from '../../_lib/createErrors';
import useVeyErrorMood from '../../_lib/useVeyErrorMood';
import { gatewayFetch, GatewayError, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { pushJobHistory } from '../../_lib/jobHistory';
import { jobStateUi } from '../../_lib/studioStates';
import { useCatalog } from '../../_lib/useCatalog';
import { useStudioJobs } from '../../_lib/useStudioJobs';
import { sendInOrder, submitErrorCode } from '../../_lib/imageBatch';
import {
  TTS_EMOTIONS,
  speechContractFor,
  defaultSpeechSettings,
  TTS_VOICES,
  ttsGenerationInputs,
} from '../../_lib/textToSpeech';
import {
  MIN_AUDITION_VOICES,
  auditionBatchNote,
  auditionCost,
} from '../../_lib/voiceAuditions';
import { recipeModelId, consumeVoiceRecipeHandoff, voiceRecipesMatch } from '../../_lib/voicePalettes';

const card = 'rounded-2xl border border-vx-border bg-vx-panel';

function errorFor(error) {
  return error instanceof GatewayError ? { code: error.code || 'gateway_error', retryAfter: error.retryAfter } : { code: 'internal' };
}

export default function TextToSpeechStudio() {
  const guard = usePaidPress();
  const { models, loading: catalogLoading, live: catalogLive, reload: reloadCatalog } = useCatalog();
  const { t, locale } = useI18n();
  const [modelId, setModelId] = useState('qwen3-tts');
  const availableModels = models.filter(item => SPEECH_MODEL_IDS.includes(item.id) && item.isSpeech && !item.gated);
  const model = availableModels.find(item => item.id === modelId) || null;
  const contract = speechContractFor(modelId);
  const isQwen = modelId === 'qwen3-tts';
  const scriptLimit = contract.scriptLimit;
  const [script, setScript] = useState('');
  const [settings, setSettings] = useState(() => defaultSpeechSettings('qwen3-tts'));
  const [balance, setBalance] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  useVeyErrorMood(error?.code);
  const [auditionVoices, setAuditionVoices] = useState([]);
  const [reusedRecipe, setReusedRecipe] = useState(null);
  const inFlight = useRef(false);
  const onUnreachable = useCallback(() => setError({ code: 'poll_unreachable' }), [setError]);
  const { jobs, generating, startJobs, addJob, clearJobs } = useStudioJobs({ onUnreachable });
  const job = jobs[0] || null;
  const busy = sending || generating;
  const cleanScript = script.trim();
  const boardActive = !isQwen && auditionVoices.length > 0;
  const boardReady = boardActive && auditionVoices.length >= MIN_AUDITION_VOICES;
  const totalCredits = boardActive ? auditionCost(model?.credits, auditionVoices) : model?.credits || 0;
  const auditionResults = jobs.some((item) => !!item.voice_id);

  const loadBalance = useCallback(async () => {
    try {
      const result = await gatewayFetch('/balance');
      setBalance(result.balance);
    } catch (next) {
      if (!(next instanceof GatewayError && next.status === 401)) setBalance(null);
    }
  }, [setBalance]);

  useEffect(() => {
    const initialRead = setTimeout(loadBalance, 0);
    window.addEventListener('veyrnox:balance-changed', loadBalance);
    return () => {
      clearTimeout(initialRead);
      window.removeEventListener('veyrnox:balance-changed', loadBalance);
    };
  }, [loadBalance]);

  useEffect(() => {
    if (catalogLoading) return undefined;
    const handoff = consumeVoiceRecipeHandoff(window.sessionStorage, getStoredUserId() || '');
    if (!handoff) {
      if (models.some(item => item.id === modelId && item.isSpeech && !item.gated)) return undefined;
      const first = SPEECH_MODEL_IDS.map(id => models.find(item => item.id === id && item.isSpeech && !item.gated)).find(Boolean);
      if (!first) return undefined;
      const timer = window.setTimeout(() => { setModelId(first.id); setSettings(defaultSpeechSettings(first.id)); setAuditionVoices([]); setReusedRecipe(null); }, 0);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      const id = recipeModelId(handoff.settings);
      if (!models.some(item => item.id === id && item.isSpeech && !item.gated)) { setError({ code: 'recipe_unavailable' }); return; }
      setModelId(id);
      setSettings(handoff.settings);
      setReusedRecipe({ name: handoff.label, settings: handoff.settings });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [catalogLoading, models, modelId]);

  function switchModel(id) {
    if (busy || !availableModels.some(item => item.id === id)) return;
    setModelId(id); setSettings(defaultSpeechSettings(id)); setAuditionVoices([]); setReusedRecipe(null); setError(null); clearJobs();
  }
  function applyRecipe(recipe, name) {
    const id = recipeModelId(recipe);
    if (busy || !availableModels.some(item => item.id === id)) { setError({ code: 'recipe_unavailable' }); return; }
    setModelId(id); setSettings(recipe); setAuditionVoices([]); setReusedRecipe({ name, settings: recipe });
  }

  async function submit() {
    if (inFlight.current || busy || catalogLoading || !model || !cleanScript || script.length > scriptLimit || balance == null || totalCredits > balance || (boardActive && !boardReady)) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    clearJobs();
    const voices = boardReady ? [...auditionVoices] : [settings.voice];
    const keys = voices.map(() => makeIdempotencyKey());
    try {
      const { started, error: failure } = await sendInOrder(voices.length, async (index) => {
        const voiceId = voices[index];
        const voice = contract.voices.find((item) => item.id === voiceId);
        const submitted = await gatewayFetch('/generations', {
          method: 'POST',
          body: JSON.stringify({
            model_id: model.id,
            idempotency_key: keys[index],
            confirmed_credits: model.credits,
            inputs: { prompt: cleanScript, ...ttsGenerationInputs({ ...settings, voice: voiceId }, modelId) },
          }),
        });
        const credits = submitted.free_allowance === true ? 0 : model.credits;
        const queued = { job_id: submitted.job_id, state: 'queued', credits, model_id: model.id, voice_id: voices.length > 1 ? voiceId : undefined, voice_recipe: { ...settings, modelId, voice: voiceId } };
        (index === 0 ? startJobs : addJob)(queued);
        pushJobHistory({ idempotent: submitted.idempotent, job_id: submitted.job_id, model_id: model.id, credits, prompt: cleanScript.slice(0, 60), name: voices.length > 1 ? `Audition · ${voice?.label || 'Stock voice'}` : (cleanScript.slice(0, 40) || 'Stock voice') });
        if (submitted.balance_after != null) setBalance(submitted.balance_after);
      });
      if (started > 0) notifyBalanceChanged();
      if (failure) {
        const next = errorFor(failure);
        const code = submitErrorCode(next.code);
        setError({ ...next, code, note: auditionBatchNote(started, voices, code === 'outcome_unknown') });
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  function startAgain() {
    if (busy) return;
    clearJobs();
    setError(null);
  }

  const blocked = !catalogLive || busy || balance == null || catalogLoading || !model || !cleanScript || script.length > scriptLimit || !Number.isFinite(model.credits) || (boardActive && !boardReady);
  const errorCopy = error?.code === 'recipe_unavailable' ? t('app.audio.qwen.recipeUnavailable') : error?.code === 'inputs_invalid:tts_voice' ? t('app.create.error.inputs_invalid:tts_voice') : error ? ERROR_COPY[error.code] || 'The speech job did not start. Check Library before trying again.' : '';
  const reusedRecipeMatches = Boolean(reusedRecipe && voiceRecipesMatch({ ...settings, modelId }, reusedRecipe.settings));

  return (
    <div className="min-h-dvh bg-vx-base text-vx-fg">
      <AppNav balance={balance} active="create" />
        <CreatePageLayout title={t('label.Text to Speech')} balance={balance} results={
            <section className={`${card} overflow-hidden`}>
              <div className="flex items-center justify-between border-b border-vx-border px-5 py-4">
                <div><p className="text-sm font-semibold text-vx-fg-muted">Result</p><h2 className="mt-1 font-black">{auditionResults ? 'Audition results' : 'Stock-voice audio'}</h2></div>
                {job && !auditionResults && <Chip tone={job.state === 'failed' ? 'danger' : 'accent'}>{jobStateUi(job).label}</Chip>}
              </div>
              <div className="bg-vx-base p-4 lg:min-h-44">
                {auditionResults ? (
                  <div className="space-y-3" aria-label="Audition Board results">
                    {jobs.map((item) => {
                      const voice = TTS_VOICES.find((candidate) => candidate.id === item.voice_id);
                      return (
                        <article key={item.job_id} className="overflow-hidden rounded-xl border border-vx-border bg-vx-panel" aria-label={`${voice?.label || 'Stock voice'} audition`}>
                          <div className="flex items-center justify-between gap-3 border-b border-vx-border px-3 py-2.5"><p className="text-xs font-extrabold">{voice?.label || 'Stock voice'}</p><Chip tone={item.state === 'failed' ? 'danger' : 'accent'}>{jobStateUi(item).label}</Chip></div>
                          <div className="p-3">{(item?.asset_url || item?.state === 'succeeded') ? <JobAssetPreview job={item} /> : <p className="py-5 text-center text-xs text-vx-fg-muted">This provider audition is {jobStateUi(item).label.toLowerCase()}.</p>}</div>
                          {item.state === 'failed' && <p className="border-t border-vx-border px-3 py-2.5 text-xs text-vx-danger">{failedJobCopy(item)}</p>}
                          {item.state === 'succeeded' && item.asset_url && <div className="flex flex-wrap gap-2 border-t border-vx-border px-3 py-2.5"><DownloadAsset row={item} label="Download" className="inline-flex min-h-11 items-center rounded-full bg-vx-accent px-3 text-[11px] font-extrabold text-vx-accent-ink" errorClassName="basis-full text-xs text-vx-danger" /><SaveToAudioShelfButton jobId={item.job_id} name={`Audition · ${voice?.label || 'Stock voice'}`} purpose="character-performance" queueSource="speech" voiceRecipe={item.voice_recipe} offerSignature/><Link href={`/app/performance?audio=${encodeURIComponent(item.job_id)}`} className="inline-flex min-h-11 items-center text-[11px] font-bold text-vx-accent underline focus-visible:outline-2 focus-visible:outline-vx-accent">Use for lip sync</Link></div>}
                        </article>
                      );
                    })}
                  </div>
                ) : (job?.asset_url || job?.state === 'succeeded') ? <JobAssetPreview job={job} /> : <div className="flex items-center justify-center p-4 lg:min-h-32 text-center text-sm text-vx-fg-muted">{boardActive ? 'Add two or three voices, then approve the clearly priced Audition Board.' : 'The finished audio will be playable here and stored in Library.'}</div>}
              </div>
              {job?.state === 'failed' && <p className="border-t border-vx-border px-5 py-4 text-sm text-vx-danger">{failedJobCopy(job)}</p>}
              {job?.state === 'succeeded' && job?.asset_url && (
                <div className="flex flex-wrap gap-2 border-t border-vx-border px-5 py-4">
                  <DownloadAsset row={job} label="Download audio" className="inline-flex min-h-11 items-center rounded-full bg-vx-accent px-4 text-xs font-extrabold text-vx-accent-ink" errorClassName="basis-full text-xs text-vx-danger" />
                  
                  <SaveToAudioShelfButton jobId={job.job_id} name={`Stock voice · ${speechContractFor(job.model_id)?.voices.find((item) => item.id === (job.voice_recipe?.voice || settings.voice))?.label || 'Speech'}`} purpose="narration-presenter" queueSource="speech" voiceRecipe={job.voice_recipe} offerSignature className="inline-flex min-h-11 items-center rounded-full border border-vx-border px-4 text-xs font-extrabold disabled:opacity-60"/>
                  <Link href={`/app/performance?audio=${encodeURIComponent(job.job_id)}`} className="inline-flex min-h-11 items-center px-2 text-xs font-bold text-vx-accent underline focus-visible:outline-2 focus-visible:outline-vx-accent">Use for lip sync</Link>
                  <button type="button" onClick={startAgain} className="min-h-11 px-2 text-xs font-bold text-vx-fg-muted underline focus-visible:outline-2 focus-visible:outline-vx-accent">Adjust and create another</button>
                </div>
              )}
              {auditionResults && !generating && <div className="border-t border-vx-border px-5 py-4"><button type="button" onClick={startAgain} className="min-h-11 text-xs font-bold text-vx-accent underline focus-visible:outline-2 focus-visible:outline-vx-accent">Adjust and audition again</button></div>}
              {jobs.some(item => item.state === 'succeeded' && item.asset_url) && <OutputFileDisclosure className="m-4" />}
            </section>


        }>
          <section className={`${card} p-4`}>
            <label htmlFor="tts-script" className="sr-only">Speech script</label>
            <PromptBox id="tts-script" aria-label="Speech script" value={script} maxLength={scriptLimit} rows={3} autoSize disabled={busy} onChange={(event) => { setScript(event.target.value); setError(null); }} placeholder="Write exactly what the stock voice should say…">
              <span className="ms-auto font-vx-mono text-xs text-vx-fg-muted">{script.length}/{scriptLimit}</span>
            </PromptBox>
            <div className="mt-3 flex flex-wrap gap-2">
              {catalogLive && availableModels.length === 1 && <p className="text-sm">{availableModels[0].name} · {t('app.b90.only')}</p>}
              {availableModels.length > 1 && <ControlPopover closeLabel={t('create.oneScreen.close')} icon="cube" label={t('app.create.generationModel')} value={model?.name}>
                <ControlSelect label={t('app.create.generationModel')} options={availableModels.map(item => item.id)} value={modelId} onChange={switchModel} disabled={busy} formatOption={id => {
                  const item = availableModels.find(option => option.id === id);
                  if (!catalogLive || !Number.isFinite(item?.credits)) return item?.name || id;
                  return item.name + ' · ' + t(pluralKey(t, locale, 'app.create.credits', item.credits), { count: item.credits.toLocaleString(localeTag(locale)) });
                }} />
              </ControlPopover>}
              <ControlPopover closeLabel={t('create.oneScreen.close')} icon="microphone" label={t('create.oneScreen.voice')} value={contract.voices.find(item => item.id === settings.voice)?.label}>
                <select aria-label={t('create.oneScreen.voice')} value={settings.voice} disabled={busy} onChange={event => setSettings({ ...settings, voice: event.target.value })} className="min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3 focus-visible:outline-2 focus-visible:outline-vx-accent">
                  {contract.voices.map(voice => <option key={voice.id} value={voice.id}>{voice.label}</option>)}
                </select>
              </ControlPopover>
              <ControlPopover closeLabel={t('create.oneScreen.close')} icon="sliders" label={t('create.oneScreen.more')} wide keepMounted>
                <ControlSelect label="Speech language" options={contract.languages} value={settings.language} disabled={busy} onChange={(language) => setSettings({ ...settings, language })} formatOption={(language) => (language === 'auto' ? 'Auto language' : language)} />
                {!isQwen && <ControlSelect label="Speaking style" options={TTS_EMOTIONS} value={settings.emotion} disabled={busy} onChange={(emotion) => setSettings({ ...settings, emotion })} formatOption={(emotion) => emotion[0].toUpperCase() + emotion.slice(1)} />}
                {isQwen ? <QwenSpeechControls settings={settings} onSettings={setSettings} disabled={busy} /> : <TextToSpeechControls oneScreen recipeId="stock-voice" script={script} settings={settings} onSettings={setSettings} onScript={setScript} auditionVoices={auditionVoices} onAuditionVoices={setAuditionVoices} />}
                <VoiceRecipeLibrary acceptedModels={availableModels.map(item => item.id)} oneScreen onApply={applyRecipe} />
              </ControlPopover>
            </div>
          </section>
          {error ? <p role="alert" className="text-xs text-vx-danger">{errorCopy}{error.retryAfter ? ` Retry in ${error.retryAfter}s.` : ''}{error.note ? ` ${error.note}` : ''}</p>
            : !catalogLoading && (!catalogLive || !model) ? <p role="status" className="text-xs text-vx-fg-muted">{t('app.b90.failed')} <button type="button" className="min-h-12 underline" onClick={reloadCatalog}>{t('app.hardPaywall.retry')}</button></p>
            : script.length > scriptLimit ? <p role="alert" className="text-xs text-vx-danger">{t('app.audio.qwen.tooLong', { limit: scriptLimit })}</p>
            : balance != null && totalCredits > balance ? <p role="status" className="text-xs text-vx-danger">{t('app.b90.need', { have: balance, cost: totalCredits, short: totalCredits - balance })} <Link href="/app/credits" className="inline-flex min-h-11 items-center underline focus-visible:outline-2 focus-visible:outline-vx-accent">Add credits</Link>.</p>
            : reusedRecipe ? <div role="status" className={`mt-4 rounded-xl border px-4 py-3 text-xs leading-5 ${reusedRecipeMatches?'border-vx-accent/30 bg-vx-accent/[0.06] text-vx-fg-muted':'border-vx-danger/30 bg-vx-danger/[0.05] text-vx-danger'}`}><strong>{reusedRecipeMatches?'Voice Recipe loaded:':'Voice Recipe modified:'}</strong> {reusedRecipe.name}. {reusedRecipeMatches?'Add a fresh script, review every setting and approve the current price when ready. No script or audio was carried here.':'Current controls no longer match this saved recipe.'}{!reusedRecipeMatches&&<button type="button" onClick={()=>applyRecipe(reusedRecipe.settings, reusedRecipe.name)} className="ml-2 min-h-11 font-extrabold underline focus-visible:outline-2 focus-visible:outline-vx-accent">Restore recipe</button>}</div>
            : !cleanScript ? <p role="status" className="text-xs text-vx-fg-muted">Add a script to continue.</p> : null}
          <PricedCreateButton amount={!catalogLoading && catalogLive && model ? totalCredits : null} amountKind="speech" creditsText={catalogLoading ? undefined : catalogLive && model ? t(pluralKey(t, locale, 'app.create.credits', totalCredits), { count: totalCredits.toLocaleString(localeTag(locale)) }) : t('app.b90.noPrice')} disabled={blocked} busy={busy} onPress={guard({ kind: 'speech', price: totalCredits, balance }, submit)} label={sending ? (boardActive ? 'Submitting auditions…' : 'Submitting…') : generating ? (auditionResults ? 'Creating auditions…' : 'Creating speech…') : catalogLoading ? t('app.b90.check') : t('app.b90.create')} />
        </CreatePageLayout>
    </div>
  );
}
