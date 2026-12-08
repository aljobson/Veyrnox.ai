'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
export function MusicDescribeRestoredNotice({ onStartFresh, disabled = false }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState(false);
  const keep = useRef(null), start = useRef(null);
  useEffect(() => { if (confirm) keep.current?.focus(); }, [confirm]);
  function cancel() { setConfirm(false); window.requestAnimationFrame(() => start.current?.focus()); }
  return <div role="status" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancel(); } }} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-xs text-vx-fg-body">
    <span>{confirm ? t('app.music.suno.clearDraftQuestion') : t('app.music.suno.draftRestored')}</span>
    {confirm ? <div className="flex gap-2"><button type="button" disabled={disabled} onClick={() => { onStartFresh(); setConfirm(false); }} className="min-h-11 px-2 text-vx-danger">{t('app.music.suno.clear')}</button><button ref={keep} type="button" onClick={cancel} className="min-h-11 px-2">{t('app.music.suno.keep')}</button></div>
      : <button ref={start} type="button" disabled={disabled} onClick={() => setConfirm(true)} className="min-h-11 px-2 font-bold disabled:opacity-40">{t('app.music.suno.startFresh')}</button>}
  </div>;
}
