'use client';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../../components/I18nProvider';
import { localeTag } from '../../../../lib/i18n/locales.mjs';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { hasBlockWithoutCard, videoPlan } from '../../_lib/studioSkills';
import { videoSession } from '../../_lib/videoTransfer';
import { fromApi } from '../../_lib/useCatalog';
import { stageChatStudioDraft } from '../../_lib/chatStudioDraft';
import { CopyButton } from '../CopyButton';



/**
 * An Open in Studio card for each Studio draft in an assistant reply (ADR-0073). A draft is checked against the live catalog
 * first, so only a model the Studio sells can be offered, and its price is the catalog's. Opening it fills the Studio's prompt
 * through the same sessionStorage hand-off the landing page uses; nothing is charged until the person presses Generate there.
 * The card shows the whole prompt, because the reply itself no longer shows the block it came from.
 * A draft that gets no card leaves one line with the way to Create, above the cards and so right under the text that has its prompt. It waits for the list of models, which can still bring the card.
 * `rules`: how this reply is read (replyRules in studioSkills.js). A reply made with a chosen skill is read with none.
 */
export function StudioDraftCards({ text, models, request, live, loading = false, rules = {}, oddlingHandoff = null }) {
  const { t, locale } = useI18n();
  const credits = count => t(pluralKey(t, locale, 'app.chat.price', count), { count: locale === 'en' ? count : count.toLocaleString(localeTag(locale)) });
  const router = useRouter();
  const [failedDraft, setFailedDraft] = useState(-1);
  const [busy, setBusy] = useState(-1);
  const [retry, setRetry] = useState(-1);
  const checking = useRef(false);
  const [review, setReview] = useState(null);
  const [origin] = useState(videoSession);
  const update = review?.text === text && review.models === models ? review : null;
  const plan = videoPlan(text, update?.fresh || models, rules, request, live && !loading);
  const drafts = plan.cards;
  if (plan.issue) return loading ? null : (
    <div className="mt-3 space-y-2 text-sm wrap-anywhere">
      {plan.prompts.map((prompt, i) => <p key={i} dir="auto" className="whitespace-pre-wrap">{prompt}</p>)}
      <p role="status">
      {t('app.chat.drafts.' + plan.issue)} <bdi>{plan.requested}</bdi>
      {plan.choices && <> · {t('app.chat.drafts.available')} <bdi>{plan.choices}</bdi></>}
      </p>
      <Link href="/app/create" className="inline-block py-2 underline">{t('public.vey.action.open_create')}</Link>
    </div>
  );
  const noCard = !loading && hasBlockWithoutCard(text, models, rules) && (
    <p className="mt-3 text-sm text-vx-fg-muted">
      {t('app.chat.drafts.noCard')}{' '}
      <Link href="/app/create" className="inline-block font-semibold text-vx-fg underline">{t('public.vey.action.open_create')}</Link>
    </p>
  );
  if (drafts.length === 0) return noCard || null;
  const open = async (d, index, button) => {
    if (d.videoFit) {
      if (checking.current) return;
      if (!origin || origin !== videoSession()) { setFailedDraft(index); return; }
      checking.current = true; setBusy(index); setFailedDraft(-1); setRetry(-1);
      try {
        const res = await fetch('/api/catalog', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        const fresh = res.ok ? fromApi((await res.json()).models) : [];
        const checked = videoPlan(text, fresh, rules, request, live && !loading).cards[index];
        if (!button.isConnected) return;
        if (origin !== videoSession()) { setFailedDraft(index); return; }
        if (!checked) { setRetry(index); return; }
        if (JSON.stringify(checked) !== JSON.stringify(d)) {
          setReview({ text, models, fresh });
          return;
        }
      } catch { setRetry(index); return; }
      finally { checking.current = false; setBusy(-1); }
    }
    const destination = stageChatStudioDraft(d.videoFit ? null : window.sessionStorage, d, oddlingHandoff, Date.now(), origin);
    if (!destination) { setFailedDraft(index); return; }
    setFailedDraft(-1);
    router.push(destination);
  };
  return (
    <>
    {noCard}
    {update?.fresh && <p role="alert">{t('app.chat.drafts.requote')}</p>}
    <ul className="mt-3 grid grid-cols-1 gap-2" aria-label={t("app.chat.drafts.label")}>
      {drafts.map((d, i) => (
        <li key={`${d.model}-${i}`} className="flex flex-col gap-2 rounded-xl border border-vx-border bg-vx-panel p-3 sm:flex-row sm:items-start sm:justify-between">
          <span className="min-w-0 text-sm">
            <span className="block font-semibold">{drafts.length > 1 ? t('app.chat.drafts.shot', { count: locale === 'en' ? i + 1 : (i + 1).toLocaleString(localeTag(locale)) }) : ''}{d.name} {d.videoFit && <bdi>{d.aspect} · {d.videoFit.seconds}s · </bdi>}<span className="font-vx-mono text-xs text-vx-money vx-num">{credits(d.credits)}</span></span>
            <span dir="auto" className="block whitespace-pre-wrap wrap-anywhere text-vx-fg-muted">{d.prompt}</span>
            {d.needs.length > 0 && <span className="block text-xs text-vx-fg-muted">{t('app.chat.drafts.needs', { needs: d.needs.map(slot => tOr(t, `public.library.${slot}`, slot)).join(t('app.chat.drafts.and')) })}</span>}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-2">
            <button type="button" aria-disabled={d.videoFit ? busy >= 0 : undefined} aria-busy={busy === i} onClick={event => open(d, i, event.currentTarget)} className="rounded-full bg-vx-accent px-4 py-2 text-sm font-semibold text-vx-accent-ink">{t(busy === i ? 'app.chat.workspace.checking' : retry === i ? 'app.chat.drafts.retry' : 'app.film.output.open')}</button>
            {retry === i && <span role="status" className="max-w-64 text-xs">{t('app.chat.drafts.unavailable')} <Link className="underline" href="/app/create">{t('public.vey.action.open_create')}</Link></span>}
            {failedDraft === i && (
              <span role="alert" className="max-w-64 text-end text-xs leading-5 text-vx-danger">
                {t(d.videoFit ? 'app.chat.drafts.expired' : 'app.chat.drafts.handoffFailed')}{' '}
                <CopyButton value={d.prompt} label={t('app.chat.drafts.copyPrompt')} className="ms-1" />
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
    </>
  );
}
