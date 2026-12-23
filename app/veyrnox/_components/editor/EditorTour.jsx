'use client';
import { useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { Button } from '../Button';

// Same three steps as the mobile editor tour. The seen flag is kept in this browser only.
export const EDITOR_TOUR_KEY = 'veyrnox.editor.tour.v1';

const STEP_COUNT = 3;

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

  const last = index === STEP_COUNT - 1;
  const close = () => { saveSeen(); setDismissed(true); };
  const stepTitle = tOr(t, `app.editor.tour.step${index + 1}.title`, '');
  const stepBody = tOr(t, `app.editor.tour.step${index + 1}.body`, '');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="editor-tour-title" className="w-full max-w-md rounded-2xl bg-vx-panel p-5 shadow-xl">
        <p className="text-xs text-vx-fg-muted">
          {tOr(t, 'app.editor.tour.title', '')} {index + 1}/{STEP_COUNT}
        </p>
        <h2 id="editor-tour-title" className="mt-1 text-lg font-bold">{stepTitle}</h2>
        <p className="mt-2 text-sm">{stepBody}</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button onClick={() => (last ? close() : setIndex(index + 1))}>
            {last ? tOr(t, 'app.editor.tour.done', '') : tOr(t, 'app.editor.tour.next', '')}
          </Button>
          <button type="button" onClick={close} className="py-2 text-center text-sm text-vx-fg-muted underline">
            {tOr(t, 'app.editor.tour.skip', '')}
          </button>
        </div>
      </section>
    </div>
  );
}
