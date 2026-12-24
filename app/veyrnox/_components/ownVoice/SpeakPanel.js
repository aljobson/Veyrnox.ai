'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';
import { QWEN_LANGUAGES, QWEN_SCRIPT_LIMIT } from '../../../../lib/qwenSpeechInputs.js';
import { failedJobCopy } from '../../_lib/createErrors';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { submitErrorCode } from '../../_lib/imageBatch';
import { pushJobHistory } from '../../_lib/jobHistory';
import { useStudioJobs } from '../../_lib/useStudioJobs';
import { Button } from '../Button';
import { DownloadAsset } from '../DownloadAsset';
import { useOfferBalance, usePaidPress } from '../HardPaywallFlag';
import { JobAssetPreview } from '../JobAssetPreview';

const LANGUAGE_CODES = { Chinese: 'zh', English: 'en', German: 'de', Italian: 'it', Portuguese: 'pt', Spanish: 'es', Japanese: 'ja', Korean: 'ko', French: 'fr' };

/** Write a script and buy one reading of it in the chosen saved voice. */
export function SpeakPanel({ voice, offer, onPriceChanged }) {
  const { t, locale } = useI18n();
  const guard = usePaidPress();
  const balance = useOfferBalance(true);
  const [script, setScript] = useState('');
  const [language, setLanguage] = useState('auto');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const { jobs, generating, startJobs, clearJobs } = useStudioJobs({ onUnreachable: () => setError(t('app.myVoice.error.unknown')) });
  const job = jobs[0];
  const busy = sending || generating;
  const languageNames = new Intl.DisplayNames([localeTag(locale, 'en')], { type: 'language' });
  const price = offer ? t(pluralKey(t, locale, 'app.create.credits', offer.credits), { count: offer.credits.toLocaleString(localeTag(locale)) }) : '';
  const short = offer && balance != null && offer.credits > balance;

  async function submit() {
    const prompt = script.trim();
    if (inFlight.current || busy || !prompt || !offer || !voice) return;
    inFlight.current = true;
    setSending(true);
    setError('');
    clearJobs();
    try {
      const sent = await gatewayFetch('/generations', {
        method: 'POST',
        body: JSON.stringify({
          model_id: offer.model_id, idempotency_key: makeIdempotencyKey(), confirmed_credits: offer.credits, consent: true,
          references: [{ slot: 'audio', origin: 'voice', voice_id: voice.id }], inputs: { prompt, tts_language: language },
        }),
      });
      startJobs({ job_id: sent.job_id, state: 'queued', credits: offer.credits, model_id: offer.model_id });
      pushJobHistory({ job_id: sent.job_id, idempotent: sent.idempotent, model_id: offer.model_id, credits: offer.credits, prompt: prompt.slice(0, 60), name: voice.name });
      notifyBalanceChanged();
    } catch (reason) {
      if (reason?.code === 'credit_confirmation_mismatch') { onPriceChanged(); setError(t('app.myVoice.error.price')); }
      else setError(t(submitErrorCode(reason?.code || 'internal') === 'outcome_unknown' ? 'app.myVoice.error.unknown' : 'app.myVoice.error.create'));
    } finally { inFlight.current = false; setSending(false); }
  }

  return (
    <section aria-labelledby="speak-title" className="rounded-2xl border border-vx-border bg-vx-panel p-5 sm:p-6">
      <h2 id="speak-title" className="text-xl font-black">{t('app.myVoice.speakTitle')}</h2>
      <label htmlFor="own-voice-script" className="mt-4 flex items-baseline justify-between gap-3 text-sm font-bold">{t('app.myVoice.script')}<span className="font-vx-mono text-xs font-normal text-vx-fg-muted">{script.length}/{QWEN_SCRIPT_LIMIT}</span></label>
      <textarea id="own-voice-script" value={script} maxLength={QWEN_SCRIPT_LIMIT} rows={5} disabled={busy} onChange={(event) => setScript(event.target.value)} className="mt-2 w-full resize-y rounded-xl border border-vx-field bg-vx-base px-4 py-3 text-base focus-visible:outline-2 focus-visible:outline-vx-accent" />
      <label className="mt-4 block text-sm font-bold">{t('app.myVoice.language')}
        <select value={language} disabled={busy} onChange={(event) => setLanguage(event.target.value)} className="mt-2 block min-h-11 w-full rounded-xl border border-vx-field bg-vx-base px-3 font-normal sm:w-64 focus-visible:outline-2 focus-visible:outline-vx-accent">
          {QWEN_LANGUAGES.map((value) => <option key={value} value={value}>{value === 'auto' ? t('app.myVoice.languageAuto') : languageNames.of(LANGUAGE_CODES[value])}</option>)}
        </select>
      </label>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="button" disabled={!script.trim() || !offer || busy || short} onClick={guard({ kind: 'voice', balance, price: offer?.credits }, submit)} className="min-h-11">{busy ? t('app.myVoice.creating') : t('app.myVoice.create')}</Button>
        <span className="text-sm font-bold">{price}</span>
      </div>
      {!offer && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('app.myVoice.notReady')}</p>}
      {short && <p role="status" className="mt-3 text-sm text-vx-danger">{t('app.b90.need', { have: balance, cost: offer.credits, short: offer.credits - balance })} <Link href="/app/credits" className="inline-flex min-h-11 items-center underline">{t('app.myVoice.addCredits')}</Link></p>}
      {error && <p role="alert" className="mt-3 text-sm text-vx-danger">{error}</p>}
      {job?.state === 'failed' && <p role="alert" className="mt-3 text-sm text-vx-danger">{failedJobCopy(job)}</p>}
      {job?.state === 'succeeded' && <div className="mt-5 border-t border-vx-border pt-5"><JobAssetPreview job={job} />
        {job.asset_url && <DownloadAsset row={job} label={t('app.myVoice.download')} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-vx-border px-5 text-sm font-extrabold" errorClassName="text-sm text-vx-danger" />}
      </div>}
    </section>
  );
}
