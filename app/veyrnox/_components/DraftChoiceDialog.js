'use client';
import { useRef } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { Modal } from './Modal';

// Every setting a copy carries, as plain values: two copies with the same words can still differ here, and the person
// must see what before choosing.
const settingsOf = value => [value.goal !== 'all' && value.goal, value.duration, value.aspect, value.count > 1 && `×${value.count}`,
  value.seed && `seed ${value.seed}`, value.negative?.trim() && `“${value.negative.trim()}”`, value.voice?.trim() && `“${value.voice.trim()}”`,
  value.cinemaOn && 'cinema', value.characterOn && 'character',
  Object.values(value.sources || {}).flat().length > 0 && `${Object.values(value.sources).flat().length}📎`].filter(Boolean).join(' · ');
const sameCopy = (a, b) => a.prompt === b.prompt && a.modelId === b.modelId && settingsOf(a) === settingsOf(b);
export default function DraftChoiceDialog({ choice }) {
  const { t } = useI18n();
  const keepButton = useRef(null);
  if (!choice) return null;
  const { handover, tab, account, keep, useNew } = choice;
  const copies = [
    ...(handover ? [['new', handover]] : []),
    ...(tab ? [['tab', tab]] : []),
    ...(account && (!tab || !sameCopy(account, tab)) ? [['account', account]] : []),
  ];
  const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vx-accent focus-visible:ring-offset-2 focus-visible:ring-offset-vx-panel';
  return <Modal onCancel={keep} initialFocusRef={keepButton} aria-labelledby="draft-choice-title" aria-describedby="draft-choice-help" className="items-center justify-center p-4">
    <section className="flex max-h-full w-full max-w-xl flex-col rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-6">
      <h2 id="draft-choice-title" className="font-vx text-xl font-bold">{t('app.create.draftChoice.title')}</h2>
      <p id="draft-choice-help" className="mt-2 text-sm text-vx-fg-body">{t('app.create.draftChoice.help')}</p>
      <div className="mt-4 min-h-0 space-y-4 overflow-y-auto">
        {copies.map(([name, value]) => <section key={name} className="rounded-xl border border-vx-border p-4">
          <h3 className="text-sm font-bold">{t(`app.create.draftChoice.${name}`)}</h3>
          <p className="mt-1 break-all font-vx-mono text-xs text-vx-fg-muted">{[value.modelId, settingsOf(value)].filter(Boolean).join(' · ')}</p>
          <p dir="auto" className="ph-no-capture mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm text-vx-fg-body">{value.prompt}</p>
        </section>)}
      </div>
      <div className="mt-6 flex shrink-0 flex-col gap-3">
        <button type="button" onClick={useNew} className={`min-h-13 rounded-xl bg-vx-accent px-4 py-3 font-bold text-vx-accent-ink hover:bg-vx-accent-hover ${focus}`}>{t(handover ? 'app.create.draftChoice.useNew' : 'app.create.draftChoice.useAccount')}</button>
        <button ref={keepButton} type="button" onClick={keep} className={`min-h-11 rounded-xl border border-vx-border px-4 py-3 font-bold text-vx-fg ${focus}`}>{t('app.create.draftChoice.keep')}</button>
      </div>
    </section>
  </Modal>;
}
