'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PromptOver, promptUse } from '../../_components/PromptCount';
import { CREATE_KINDS, HANDED_OVER, openHandedKind } from '../../_lib/createKinds';

const LABEL = { musicVideo: 'app.create.workflow.musicVideo.label', song: 'app.create.workflow.song.label' };
const CHOICE = 'vx-press min-h-11 rounded-full px-3.5 py-1.5 text-xs font-semibold text-vx-fg-body aria-pressed:bg-vx-fg aria-pressed:text-vx-base focus-visible:outline-2 focus-visible:outline-vx-accent';

// What the box makes. Image and Video change the box in place. Song and AI Music Video open their own screen with the same words;
// words too long for it are never cut without a word: the person hears by how much, and can still go there.
export function CreateKindTabs({ goal, model, pickGoal, prompt, typed, promptDisplay, t, locale }) {
  const router = useRouter();
  // The box makes what its model makes: a link can open a model without choosing a type, and then the goal is only a list filter.
  const making = ['image', 'video'].includes(model?.kind) ? model.kind : goal;
  const [refused, setRefused] = useState(null);
  // Only the person's own words are handed on: not a template's private prompt, nor the sample shown before they type.
  const words = promptDisplay.hidden || typed === null ? '' : prompt.trim();
  const use = refused && promptUse(words, HANDED_OVER[refused]);
  const choose = kind => {
    setRefused(null);
    if (kind === making) return; // pressing it again must not swap the person's model for the starter one
    if (!HANDED_OVER[kind]) { pickGoal(kind); return; }
    if (promptUse(words, HANDED_OVER[kind]).over) { setRefused(kind); return; }
    openHandedKind(kind, words, router);
  };
  return <div className="min-w-0">
    <div role="group" data-testid="create-kinds" aria-label={t('app.create.goal.label')} className="inline-flex max-w-full flex-wrap rounded-2xl border border-vx-border p-0.5">
      {CREATE_KINDS.map(([kind, key]) => <button key={kind} type="button" data-testid={`create-kind-${kind}`} aria-pressed={kind === making} onClick={() => choose(kind)} className={CHOICE}>{t(key)}</button>)}
    </div>
    {use?.over ? <div data-testid="create-kind-refused" className="mt-2 flex flex-wrap items-center gap-3">
      <PromptOver t={t} locale={locale} used={use.used} max={use.max} className="text-sm font-bold" />
      <button type="button" onClick={() => openHandedKind(refused, '', router)} className="min-h-11 text-xs font-semibold text-vx-accent underline underline-offset-2">{t(LABEL[refused])}</button>
    </div> : null}
  </div>;
}
