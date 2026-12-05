'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { rankCommands } from '../../../_lib/music/beat/beatCommands.mjs';
import { button, input } from './beatStyles';

const GROUPS = ['actions', 'add', 'go'];
export default function BeatCommandPalette({ open, close, commands, run }) {
  const { t } = useI18n();
  const dialog = useRef(null), opener = useRef(null), field = useRef(null);
  const [query, setQuery] = useState(''), [active, setActive] = useState(0);
  const listId = useId();
  const results = useMemo(() => rankCommands(commands, query), [commands, query]);
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const element = dialog.current; element.showModal();
    setQuery(''); setActive(0);
    return () => { element.close(); if (opener.current?.isConnected) opener.current.focus(); };
  }, [open]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => { document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' }); }, [active, listId]);
  function choose(item) { if (!item) return; close(); run(item.id); }
  function key(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((n) => Math.min(results.length - 1, n + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((n) => Math.max(0, n - 1)); }
    else if (event.key === 'Enter') { event.preventDefault(); choose(results[active]); }
  }
  return <dialog data-beat-read ref={dialog} onClose={close} aria-label={t('app.music.beat.palette.title')}
    className="m-auto mt-[12vh] w-full max-w-xl rounded-2xl border-0 bg-vx-panel p-4 text-vx-fg shadow-2xl shadow-black/50 backdrop:bg-black/50">
    <input ref={field} autoFocus type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
      aria-activedescendant={results.length ? `${listId}-${active}` : undefined} aria-label={t('app.music.beat.palette.title')}
      placeholder={t('app.music.beat.palette.placeholder')} className={`${input} w-full rounded-full`} value={query}
      onChange={(e) => setQuery(e.target.value)} onKeyDown={key} />
    <p role="status" aria-live="polite" className="sr-only">{t('app.music.beat.palette.count', { count: results.length })}</p>
    <ul id={listId} role="listbox" aria-label={t('app.music.beat.palette.results')} className="mt-3 max-h-[50vh] space-y-1 overflow-y-auto">
      {GROUPS.flatMap((group) => {
        const rows = results.map((item, index) => ({ item, index })).filter(({ item }) => item.group === group);
        return rows.length ? [
          <li key={`h-${group}`} role="presentation" className="px-3 pt-2 text-xs font-bold uppercase tracking-wide text-vx-fg-muted">{t(`app.music.beat.palette.group.${group}`)}</li>,
          ...rows.map(({ item, index }) => <li key={item.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            className={`${button} w-full cursor-pointer border-0 text-start ${index === active ? 'bg-vx-accent text-vx-accent-ink' : 'bg-transparent'}`}
            onMouseMove={() => setActive(index)} onClick={() => choose(item)}>{item.label}</li>),
        ] : [];
      })}
    </ul>
    {!results.length && <p className="px-3 py-4 text-sm text-vx-fg-muted">{t('app.music.beat.palette.empty', { query })}</p>}
  </dialog>;
}
