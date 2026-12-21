'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr, pluralKey } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { PromptCount, PromptOver, promptUse } from './PromptCount';
import { deviceStorage } from '../../../lib/firstRunHandover.js';
import { takeStudioDraft } from '../_lib/landingDraft';
import { CREATE_GOALS } from '../_lib/starterModels';
import { canTakeSignedOutLandingDraft, signedOutCandidates, signedOutModel, signedOutQuote, startSignUp } from '../_lib/signedOutCreate.mjs';
import { outputDurationLabel } from '../_lib/chatMedia';
import { useCatalog } from '../_lib/useCatalog';
import { useOnlineStatus } from '../_lib/useOnlineStatus';
import { AppNav } from './NavBar';
import { Main } from './Main';
import { CreateArtwork } from './CreateArtwork';
import { CreateReceipt } from './CreateReceipt';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent';

// ADR-0380 phase 2. `children` is the full studio, used when the link names a model this screen cannot offer.
export function SignedOutCreate({ wanted, children }) {
  const { t, locale } = useI18n();
  const [retry, setRetry] = useState(0);
  const { models, live, loading } = useCatalog(retry);
  const online = useOnlineStatus();
  const [kind, setKind] = useState('image');
  const [selection, setSelection] = useState({ wanted, picked: wanted });
  const [typed, setTyped] = useState(null);
  const [unkept, setUnkept] = useState(null);
  const [changing, setChanging] = useState(false);
  const changeButton = useRef(null);

  // A new model link supersedes a manual kind choice without resetting the person's words.
  const picked = selection.wanted === wanted ? selection.picked : wanted;
  if (selection.wanted !== wanted) setSelection({ wanted, picked: wanted });

  const model = live ? signedOutModel(models, { kind, wanted: picked }) : null;
  // Leave the landing handoff for the full studio until this screen can accept it.
  useEffect(() => {
    if (!canTakeSignedOutLandingDraft({ live, model, wanted, typed })) return;
    try {
      const draft = takeStudioDraft(window.sessionStorage, wanted);
      if (draft) setTyped(current => current ?? draft.prompt);
    } catch { /* Storage disabled: the example stays. */ }
  }, [live, model, wanted, typed]);

  const shownKind = model?.kind || kind;
  const prompt = typed ?? t(`app.create.firstGoal.example.${shownKind}`);
  if (unkept && (unkept.prompt !== prompt || unkept.modelId !== model?.id)) setUnkept(null);
  if (live && picked && !model) return children;
  const { used, max, over: tooLong } = promptUse(prompt, model);
  const quote = model ? signedOutQuote(model) : null;
  // Fastest first (the default); a cheaper model is one press away and keeps the words.
  const candidates = live ? signedOutCandidates(models, shownKind) : [];
  const number = value => Number(value).toLocaleString(localeTag(locale));

  function chooseKind(next) {
    setKind(next);
    setSelection({ wanted, picked: '' });
    setChanging(false);
  }
  function chooseModel(id) {
    setSelection({ wanted, picked: id });
    setChanging(false);
    changeButton.current?.focus();
  }
  function generate(event) {
    event.preventDefault();
    if (!model || !prompt.trim() || tooLong) return;
    const stored = startSignUp({ kind: model.kind, modelId: model.id, prompt }, {
      storage: deviceStorage(),
      allowUnstored: unkept?.prompt === prompt && unkept?.modelId === model.id,
      dispatch: detail => window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail })),
    });
    setUnkept(stored ? null : { prompt, modelId: model.id });
  }

  return (
    <div className="min-h-dvh">
      <AppNav active="create" />
      <Main className="mx-auto max-w-4xl px-4 sm:px-8 pt-6 pb-16">
        <CreateArtwork kind={shownKind} className="h-44 rounded-2xl sm:h-72" />
        <h1 className="mt-6 text-2xl sm:text-3xl font-black tracking-[-0.02em]">{t('app.create.receipt.title')}</h1>
        <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label={t('app.create.goal.label')}>
          {CREATE_GOALS.map(option => (
            <button key={option.id} type="button" data-testid={`create-goal-${option.id}`} aria-pressed={shownKind === option.id} onClick={() => chooseKind(option.id)}
              className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold ${focus} ${shownKind === option.id ? 'border-vx-accent bg-vx-accent/[0.07] text-vx-fg' : 'border-vx-border text-vx-fg-body hover:border-vx-fg-muted'}`}>
              {tOr(t, `app.create.goal.${option.id}`, option.label)}
            </button>
          ))}
        </div>
        <form onSubmit={generate} className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div>
          <textarea className="ph-no-capture block w-full rounded-2xl border border-vx-field bg-vx-panel p-3.5 text-base text-vx-fg resize-y focus:border-vx-accent focus-visible:ring-2 focus-visible:ring-vx-accent/40 outline-hidden"
            rows={4} aria-label={t('mobile.prompt')} aria-invalid={tooLong} aria-describedby="signed-out-prompt-count" value={prompt} onChange={event => setTyped(event.target.value)} />
          <PromptCount id="signed-out-prompt-count" t={t} locale={locale} used={used} max={max} className="mt-1 text-end" />
          <PromptOver t={t} locale={locale} used={used} max={max} className="mt-1 text-sm" />
          </div>
          <div>
          {model && <CreateReceipt item={[model.name, quote.seconds && outputDurationLabel(model, quote.seconds)].filter(Boolean).join(' · ')} price={t('app.create.cost', { count: number(quote.credits) })} />}
          {candidates.length > 1 && <div className="mt-3">
            <button type="button" ref={changeButton} data-testid="signed-out-model-change" aria-expanded={changing} aria-controls="signed-out-models" onClick={() => setChanging(open => !open)}
              className={`min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg hover:border-vx-fg-muted ${focus}`}>
              {t('app.create.signedOut.changeModel')}
            </button>
            {changing && <div id="signed-out-models" role="group" aria-label={t('app.create.signedOut.models')} className="mt-2 grid gap-2">
              {candidates.map((option, index) => (
                <button key={option.id} type="button" data-testid={`signed-out-model-${option.id}`} aria-pressed={option.id === model?.id} onClick={() => chooseModel(option.id)}
                  className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-start text-sm ${focus} ${option.id === model?.id ? 'border-vx-accent bg-vx-accent/[0.07] text-vx-fg' : 'border-vx-border text-vx-fg-body hover:border-vx-fg-muted'}`}>
                  <span className="min-w-0 break-words font-bold">
                    <span>{option.name}</span>
                    {index === 0 && <span className="ms-2 text-xs font-semibold text-vx-fg-muted">{t('app.create.signedOut.fastest')}</span>}
                  </span>
                  <span className="shrink-0 font-vx-mono font-bold text-vx-money vx-num">{t('app.create.cost', { count: number(signedOutQuote(option).credits) })}</span>
                </button>
              ))}
            </div>}
          </div>}
          <div role="status">
            {!live && <p className="mt-3 text-sm text-vx-fg-muted">{t(loading ? 'app.create.pricingLoading' : 'app.create.pricesUnavailable')}</p>}
            {!online && <p className="mt-3 text-sm text-vx-fg-body">{t('app.create.offline')}</p>}
            {unkept && <p className="mt-3 text-sm text-vx-danger">{t('app.create.signedOut.storageBlocked')}</p>}
          </div>
          {!live && !loading && <button type="button" onClick={() => setRetry(value => value + 1)} className={`mt-2 min-h-11 rounded-full border border-vx-border px-5 text-sm font-bold ${focus}`}>{t('app.hardPaywall.retry')}</button>}
          <button type="submit" disabled={!model || !prompt.trim() || tooLong}
            aria-label={quote ? t('app.create.generatePaid', { credits: t(pluralKey(t, locale, 'app.create.credits', quote.credits), { count: number(quote.credits) }) }) : t('label.Generate')}
            className={`vx-press mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-vx-accent px-6 py-3.5 font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover disabled:opacity-40 disabled:cursor-not-allowed ${focus}`}>
            <span>{t('label.Generate')}</span>
          </button>
          <p className="mt-3 text-center text-sm text-vx-fg-muted">{t('app.create.signedOut.next')}</p>
          </div>
        </form>
      </Main>
    </div>
  );
}
