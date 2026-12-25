'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../../components/I18nProvider';
import { PromptOver, promptUse } from '../PromptCount';
import { CREATE_KINDS, HANDED_OVER, openCreateKind, openHandedKind } from '../../_lib/createKinds';
import { useCatalog } from '../../_lib/useCatalog';

const LABEL = { musicVideo: 'app.create.workflow.musicVideo.label', song: 'app.create.workflow.song.label' };
const CHOICE = 'vx-press min-h-11 rounded-full px-3.5 py-1.5 text-xs font-semibold text-vx-fg-body aria-pressed:bg-vx-fg aria-pressed:text-vx-base focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-40';

// What the one Create box makes, on every page that draws it (ADR-0406). Words too long for the choice are never cut without
// a word: the person hears by how much, and can still go there.
export function KindChoices({ making, words, open, t, locale }) {
  const [refused, setRefused] = useState(null);
  const use = refused && promptUse(words, HANDED_OVER[refused]);
  const choose = kind => {
    setRefused(null);
    if (kind === making) return; // pressing it again must not start the box over
    if (HANDED_OVER[kind] && promptUse(words, HANDED_OVER[kind]).over) { setRefused(kind); return; }
    open(kind, words);
  };
  return <div className="min-w-0">
    <div role="group" data-testid="create-kinds" aria-label={t('app.create.goal.label')} className="inline-flex max-w-full flex-wrap rounded-2xl border border-vx-border p-0.5">
      {CREATE_KINDS.map(([kind, key]) => <button key={kind} type="button" data-testid={`create-kind-${kind}`} aria-pressed={kind === making} onClick={() => choose(kind)} className={CHOICE}>{t(key)}</button>)}
    </div>
    {use?.over ? <div data-testid="create-kind-refused" className="mt-2 flex flex-wrap items-center gap-3">
      <PromptOver t={t} locale={locale} used={use.used} max={use.max} className="text-sm font-bold" />
      <button type="button" onClick={() => open(refused, '')} className="min-h-11 text-xs font-semibold text-vx-accent underline underline-offset-2">{t(LABEL[refused])}</button>
    </div> : null}
  </div>;
}

/**
 * The choices in the Song and AI Music Video box. Every other choice opens its own page with the words so far.
 * `beforeLeave` false stays here: lyrics that could not be saved yet are not left behind, and the form says why.
 */
export function MusicKindTabs({ making, words = '', beforeLeave }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { models } = useCatalog();
  return <KindChoices making={making} words={words.trim()} t={t} locale={locale}
    open={async (kind, carried) => {
      if (beforeLeave && !await beforeLeave()) return;
      if (HANDED_OVER[kind]) openHandedKind(kind, carried, router); else openCreateKind(kind, carried, models, router);
    }} />;
}
