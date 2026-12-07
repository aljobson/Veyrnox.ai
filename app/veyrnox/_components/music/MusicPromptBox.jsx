'use client';
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { MusicCreateIcon } from './MusicCreateIcon';
import { nextMusicPrompt } from './musicWriting';
export function MusicPromptBox({ value, onChange, max, limitByCodePoint = false }) {
  const { t } = useI18n();
  const editor = useRef(null);
  useEffect(() => {
    const node = editor.current;
    if (node) { node.style.height = 'auto'; node.style.height = `${Math.min(216, Math.max(96, node.scrollHeight))}px`; }
  }, [value]);
  return <div>
    <label htmlFor="music-brief" className="sr-only">{t('app.music.suno.brief')}</label>
    <div className="rounded-2xl border border-vx-border bg-vx-base focus-within:ring-2 focus-within:ring-vx-accent">
      <textarea ref={editor} id="music-brief" rows={3} value={value} maxLength={limitByCodePoint ? undefined : max} onChange={(event) => onChange(event.target.value)} placeholder={t('app.music.suno.brief')} className="block w-full resize-none overflow-y-auto bg-transparent px-4 py-3 leading-6 focus:outline-none" />
      <div className="flex items-center justify-between px-2">
        <button type="button" aria-label={t('app.music.suno.surprise')} onClick={() => onChange(nextMusicPrompt(value))} className="grid h-11 w-11 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"><MusicCreateIcon name="wand" /></button>
        <span aria-live="polite" className="pe-2 font-vx-mono text-xs text-vx-fg-muted">{Array.from(value).length}/{max}</span>
      </div>
    </div>
  </div>;
}
