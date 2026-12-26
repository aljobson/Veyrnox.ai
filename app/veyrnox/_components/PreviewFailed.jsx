'use client';
import { useI18n } from '../../../components/I18nProvider.jsx';

// One item's preview did not load: says so beside that item and offers another try. `onMedia` sits over a still.
export function PreviewFailed({ name, onRetry, onMedia = false }) {
  const { t } = useI18n();
  const retry = t('app.templates.retry');
  return <div className={`flex flex-wrap items-center justify-between gap-x-2 rounded-xl px-3 py-1 text-sm ${onMedia ? 'absolute inset-x-2 bottom-2 z-10 border border-white/15 bg-black/85 text-white backdrop-blur-sm' : 'border border-vx-border bg-vx-base text-vx-fg-body'}`}>
    <p role="status" className="min-w-0 flex-1 text-pretty font-semibold leading-tight">{t('app.preview.failed')}</p>
    <button type="button" onClick={onRetry} aria-label={`${retry}: ${name}`}
      className="vx-press inline-flex min-h-12 min-w-12 items-center justify-center rounded-full px-2 font-bold underline underline-offset-4 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-current">{retry}</button>
  </div>;
}
