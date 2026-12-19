'use client';
import { useRef } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { Modal } from './Modal';

const button = 'min-h-11 rounded-full px-5 text-sm font-bold';

// Asks before a handle is first shown somewhere. Cancel, Escape and the backdrop send nothing.
export function HandleConsentDialog({ handle, surface, onAllow, onCancel }) {
  const { t } = useI18n();
  const cancelRef = useRef(null);
  return <Modal onCancel={onCancel} initialFocusRef={cancelRef} aria-label={t('handle.ask.title')} className="items-center justify-center px-4 backdrop-blur-xs">
    <div data-testid="handle-consent" className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-6 shadow-2xl">
      <h2 className="text-lg font-black text-vx-fg">{t('handle.ask.title')}</h2>
      <p className="mt-4 text-sm text-vx-fg-muted">{t(`handle.place.${surface}`)}</p>
      <p className="break-all text-xl font-bold text-vx-fg"><bdi dir="ltr">@{handle}</bdi></p>
      <ul className="mt-4 list-disc space-y-2 ps-5 text-sm leading-6 text-vx-fg-body">
        <li>{t(`handle.who.${surface}`)}</li>
        <li>{t('handle.ask.name')}</li>
        <li>{t('handle.ask.link')}</li>
        <li>{t('handle.ask.withdraw')}</li>
      </ul>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button ref={cancelRef} type="button" onClick={onCancel} className={`${button} border border-vx-border text-vx-fg-body hover:border-vx-accent hover:text-vx-fg`}>{t('cinema.creatorWorkspace.cancel')}</button>
        <button type="button" onClick={onAllow} className={`${button} bg-vx-accent text-vx-accent-ink hover:bg-vx-accent-hover`}>{t('handle.ask.allow')}</button>
      </div>
    </div>
  </Modal>;
}
