'use client';
import { useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { Button } from '../Button';

// Same three steps as the mobile editor tour. The seen flag is kept in this browser only.
export const EDITOR_TOUR_KEY = 'veyrnox.editor.tour.v1';

const STEPS = [
  { id: 'step1', title: 'AI Edit', body: 'Create Best Cut to remove mistakes, silences and retakes in one go.' },
  { id: 'step2', title: 'Cut, Sound, Text, Layers', body: 'Each tab opens its tools under the preview. Switch tabs at any time.' },
  { id: 'step3', title: 'Export', body: 'Export is at the top right once your project has content.' },
];

function readSeen() {
  try { return window.localStorage.getItem(EDITOR_TOUR_KEY) === 'seen'; } catch { return true; }
}

const noSubscribe = () => () => {};

function saveSeen() {
  try { window.localStorage.setItem(EDITOR_TOUR_KEY, 'seen'); } catch { /* storage blocked: the tour stays closed for this visit */ }
}

export function EditorTour() {
  const { t } = useI18n();
  // Server render and first paint treat the tour as seen, so it never flashes before the browser's stored flag is read.
  const seen = useSyncExternalStore(noSubscribe, readSeen, () => true);
  const [dismissed, setDismissed] = useState(false);
  const [index, setIndex] = useState(0);

  if (seen || dismissed) return null;

  const step = STEPS[index];
  const last = index === STEPS.length - 1;
  const close = () => { saveSeen(); setDismissed(true); };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="editor-tour-title" className="w-full max-w-md rounded-2xl bg-vx-surface p-5 shadow-xl">
        <p className="text-xs text-vx-fg-muted">
          {tOr(t, 'app.editor.tour.title', "Let's look around")} {index + 1}/{STEPS.length}
        </p>
        <h2 id="editor-tour-title" className="mt-1 text-lg font-bold">{tOr(t, `app.editor.tour.${step.id}.title`, step.title)}</h2>
        <p className="mt-2 text-sm">{tOr(t, `app.editor.tour.${step.id}.body`, step.body)}</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button onClick={() => (last ? close() : setIndex(index + 1))}>
            {last ? tOr(t, 'app.editor.tour.done', "Let's Go") : tOr(t, 'app.editor.tour.next', 'Next')}
          </Button>
          <button type="button" onClick={close} className="py-2 text-center text-sm text-vx-fg-muted underline">
            {tOr(t, 'app.editor.tour.skip', 'Skip tour')}
          </button>
        </div>
      </section>
    </div>
  );
}
