'use client';
import { useRef } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { Modal } from './Modal';

import { hasGenerationSource } from '../../../lib/generationSourceSlots.mjs';
import { compareDrafts, draftFieldValue } from '../../../lib/createDraftRecovery';
// A field's value in plain words. The list of fields comes from the draft itself (lib/createDraftRecovery), so a new
// field is compared and shown without anyone remembering to add it here.
function show(field, value) {
  if (value === null || value === undefined || value === '' || value === false) return '—';
  if (field === 'sources') return `${Object.values(value.sources || {}).flat().filter(hasGenerationSource).length || (value.needsUpload ? 1 : 0)}`;
  if (typeof value === 'object') return Object.entries(value).map(([key, val]) => `${key}: ${val}`).join(', ') || '—';
  return String(value);
}
export default function DraftChoiceDialog({ choice }) {
  const { t } = useI18n();
  const keepButton = useRef(null);
  if (!choice) return null;
  const { handover, tab, account, keep, useNew } = choice;
  const compared = tab && account ? compareDrafts(tab, account, choice.untouched) : null;
  const copies = [
    ...(handover ? [['new', handover]] : []),
    ...(tab ? [['tab', tab]] : []),
    ...(account && (!tab || !compared.same) ? [['account', account]] : []),
  ];
  const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vx-accent focus-visible:ring-offset-2 focus-visible:ring-offset-vx-panel';
  return <Modal onCancel={keep} initialFocusRef={keepButton} aria-labelledby="draft-choice-title" aria-describedby="draft-choice-help" className="items-center justify-center p-4">
    <section className="flex max-h-full w-full max-w-xl flex-col rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-6">
      <h2 id="draft-choice-title" className="font-vx text-xl font-bold">{t('app.create.draftChoice.title')}</h2>
      <p id="draft-choice-help" className="mt-2 text-sm text-vx-fg-body">{t('app.create.draftChoice.help')}</p>
      <div className="mt-4 min-h-0 space-y-4 overflow-y-auto">
        {copies.map(([name, value]) => <section key={name} className="rounded-xl border border-vx-border p-4">
          <h3 className="text-sm font-bold">{t(`app.create.draftChoice.${name}`)}</h3>
          <p className="mt-1 break-all font-vx-mono text-xs text-vx-fg-muted">{value.modelId}</p>
          <p dir="auto" className="ph-no-capture mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm text-vx-fg-body">{value.prompt}</p>
        </section>)}
      </div>
      {compared && !compared.same && <div className="mt-4 shrink-0 rounded-xl border border-vx-border p-4 text-sm text-vx-fg-body">
        {compared.differs.length > 0 && <>
          <h3 className="font-bold">{t('app.create.draftChoice.differs')}</h3>
          <ul className="mt-1 space-y-1">{compared.differs.map(field => <li key={field} className="break-words">
            <span className="font-bold">{t(`app.create.draftChoice.field.${field}`)}</span>: {t('app.create.draftChoice.tab')} “{show(field, draftFieldValue(tab, field))}” · {t('app.create.draftChoice.account')} “{show(field, draftFieldValue(account, field))}”</li>)}</ul>
        </>}
        {compared.notHeld.length > 0 && <>
          <h3 className="mt-2 font-bold">{t('app.create.draftChoice.notHeld')}</h3>
          <ul className="mt-1 space-y-1">{compared.notHeld.map(field => <li key={field} className="break-words">
            <span className="font-bold">{t(`app.create.draftChoice.field.${field}`)}</span>: “{show(field, draftFieldValue(tab, field))}”</li>)}</ul>
        </>}
      </div>}
      <div className="mt-6 flex shrink-0 flex-col gap-3">
        <button type="button" onClick={useNew} className={`min-h-13 rounded-xl bg-vx-accent px-4 py-3 font-bold text-vx-accent-ink hover:bg-vx-accent-hover ${focus}`}>{t(handover ? 'app.create.draftChoice.useNew' : 'app.create.draftChoice.useAccount')}</button>
        <button ref={keepButton} type="button" onClick={keep} className={`min-h-11 rounded-xl border border-vx-border px-4 py-3 font-bold text-vx-fg ${focus}`}>{t('app.create.draftChoice.keep')}</button>
      </div>
    </section>
  </Modal>;
}
