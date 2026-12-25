'use client';
import { useRouter } from 'next/navigation';
import { KindChoices } from '../../_components/create/KindChoices';
import { HANDED_OVER, openHandedKind } from '../../_lib/createKinds';

// Image and Video change the box in place. Song and AI Music Video draw the same box on their own page, with the same words.
export function CreateKindTabs({ goal, model, pickGoal, prompt, typed, promptDisplay, t, locale }) {
  const router = useRouter();
  // The box makes what its model makes: a link can open a model without choosing a type, and then the goal is only a list filter.
  const making = ['image', 'video'].includes(model?.kind) ? model.kind : goal;
  // Only the person's own words are handed on: not a template's private prompt, nor the sample shown before they type.
  const words = promptDisplay.hidden || typed === null ? '' : prompt.trim();
  return <KindChoices making={making} words={words} t={t} locale={locale} open={(kind, carried) => (HANDED_OVER[kind] ? openHandedKind(kind, carried, router) : pickGoal(kind))} />;
}
