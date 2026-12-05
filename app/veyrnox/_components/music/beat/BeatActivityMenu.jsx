'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { ago } from '../../../_lib/music/beat/beatActivity.mjs';
import { button } from './beatStyles';

// Recent status messages, so a result that flashed past is still readable.
export default function BeatActivityMenu({ open, close, items, clear }) {
  const { t, locale } = useI18n();
  const dialog = useRef(null), opener = useRef(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    setNow(Date.now());
    const element = dialog.current; element.showModal();
    return () => { element.close(); if (opener.current?.isConnected) opener.current.focus(); };
  }, [open]);
  return <dialog data-beat-read ref={dialog} onClose={close} aria-labelledby="beat-activity-title"
    className="m-auto mt-[12vh] w-full max-w-md rounded-2xl border-0 bg-vx-panel p-4 text-vx-fg shadow-2xl shadow-black/50 backdrop:bg-black/50">
    <div className="flex items-center justify-between gap-3">
      <h2 id="beat-activity-title" className="text-lg font-black">{t('app.music.beat.activity.title')}</h2>
      <button className={button} onClick={() => dialog.current.close()}>{t('app.music.beat.activity.close')}</button>
    </div>
    {items.length === 0 ? <p className="mt-4 text-sm text-vx-fg-muted">{t('app.music.beat.activity.empty')}</p> : <>
      <ul className="mt-3 max-h-[50vh] space-y-2 overflow-y-auto">
        {items.map((item) => <li key={item.id} className="rounded-xl bg-vx-base px-3 py-2 text-sm">
          <p className="break-words">{item.text}{item.count > 1 && <span className="ms-2 text-vx-fg-muted">×{item.count}</span>}</p>
          <p className="text-xs text-vx-fg-muted">{ago(item.at, now || item.at, locale)}</p>
        </li>)}
      </ul>
      <button className={`${button} mt-3`} onClick={clear}>{t('app.music.beat.activity.clear')}</button>
    </>}
  </dialog>;
}
