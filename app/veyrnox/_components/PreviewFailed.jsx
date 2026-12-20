'use client';
import { useI18n } from '../../../components/I18nProvider.jsx';

// One item's preview did not load: says so beside that item and offers another try. `onMedia` sits over a still.
export function PreviewFailed({ name, onRetry, onMedia = false }) {
  const { t } = useI18n();
  const retry = t('app.templates.retry');
  return <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl text-sm ${onMedia ? 'absolute inset-x-3 bottom-3 z-10 bg-black/85 px-3 text-white' : 'border border-vx-border bg-vx-base px-3 text-vx-fg-body'}`}>
    <p role="status" className="font-semibold">{t('app.preview.failed')}</p>
    <button type="button" onClick={onRetry} aria-label={`${retry}: ${name}`}
      className="vx-press inline-flex min-h-12 min-w-12 items-center justify-center px-2 font-extrabold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-current">{retry}</button>
  </div>;
}
