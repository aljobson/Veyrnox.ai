'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_LIMITS } from '../../_lib/canvasV2Graph.mjs';
import { CanvasV2Media } from './CanvasV2Media';

/** A modal layer: Escape closes it and focus returns to where it was. */
function Layer({ label, onClose, children }) {
  const panel = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus();
    return () => { if (before instanceof HTMLElement) before.focus(); };
  }, []);
  return <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} tabIndex={-1} className="w-full max-w-5xl rounded-2xl border border-[#34373F] bg-[#111216] p-3 text-[#F7F8FA] focus:outline-none">{children}</div>
  </div>;
}

export function CanvasV2Expanded({ node, onClose }) {
  const { t } = useI18n();
  const title = node.title || t(`app.canvasV2.node.${node.type}`);
  return <Layer label={t('app.canvasV2.expanded', { title })} onClose={onClose}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="truncate text-sm font-black">{title}</h2>
      <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-3 text-xs font-bold hover:bg-[#202227]">{t('app.canvasV2.close')}</button>
    </div>
    <CanvasV2Media media={node.media} title={title} large />
  </Layer>;
}

export function CanvasV2CommentDialog({ node, onClose, onSave }) {
  const { t } = useI18n();
  const [text, setText] = useState(node.comment || '');
  return <Layer label={t('app.canvasV2.action.comment')} onClose={onClose}>
    <label className="block text-sm font-bold">
      {t('app.canvasV2.action.comment')}
      <textarea value={text} maxLength={CANVAS_V2_LIMITS.comment} rows={4} onChange={event => setText(event.target.value)} placeholder={t('app.canvasV2.commentPlaceholder')}
        className="mt-2 w-full rounded-xl border border-[#34373F] bg-[#191B20] p-3 text-sm font-normal text-[#F7F8FA] placeholder:text-[#6B7080] focus:border-vx-accent focus:outline-none" />
    </label>
    <div className="mt-3 flex justify-end gap-2">
      <button type="button" onClick={onClose} className="min-h-11 rounded-full border border-[#34373F] px-4 text-xs font-bold">{t('app.canvasV2.close')}</button>
      <button type="button" onClick={() => onSave(text)} className="min-h-11 rounded-full bg-white px-4 text-xs font-black text-[#0B0C0E]">{t('app.canvasV2.commentSave')}</button>
    </div>
  </Layer>;
}
