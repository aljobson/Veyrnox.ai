'use client';

import { useEffect, useRef, useState } from 'react';

import { Modal } from '../Modal';

import { useI18n } from '../../../../components/I18nProvider';

import { insertMusicStructureLabel, musicWritingReferences, MUSIC_LYRIC_ASSISTANT_REQUEST_MAX, MUSIC_STRUCTURE_LABELS } from './musicWriting';

import { MusicCreateIcon } from './MusicCreateIcon';

export function LyricsFocusEditor({ value, onChange, maxLength, onSelectionAssistant, assistantBusy }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [references, setReferences] = useState(null);
  const [selectionRequest, setSelectionRequest] = useState('');
  const [selectionError, setSelectionError] = useState('');
  const openButton = useRef(null);
  const editor = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    editor.current?.focus();
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        window.setTimeout(() => openButton.current?.focus(), 0);
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  function close() {
    setOpen(false);
    window.setTimeout(() => openButton.current?.focus(), 0);
  }

  function insert(label) {
    onChange(insertMusicStructureLabel(value, label, maxLength));
    window.setTimeout(() => editor.current?.focus(), 0);
  }

  function findReferences() {
    const node = editor.current;
    if (!node) return;
    setReferences(musicWritingReferences(value, node.selectionStart, node.selectionEnd));
  }

  function editSelection() {
    const node = editor.current;
    if (!node || node.selectionEnd <= node.selectionStart || !value.slice(node.selectionStart, node.selectionEnd).trim()) {
      setSelectionError('Select one or more lyric lines first.');
      return;
    }
    if (!selectionRequest.trim()) return;
    setSelectionError('');
    onSelectionAssistant({ start: node.selectionStart, end: node.selectionEnd, request: selectionRequest });
  }

  return (
    <>
      <button ref={openButton} type="button" aria-label={t('app.music.suno.focusLyrics')} onClick={() => setOpen(true)} className="grid h-11 w-11 place-items-center rounded-full border border-vx-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"><MusicCreateIcon name="frameCorners" /></button>
      {open ? (
        <Modal onCancel={close} instant className="overflow-y-auto bg-vx-base p-4 text-vx-fg sm:p-8" aria-labelledby="lyrics-editor-title">
          <div className="mx-auto flex min-h-full max-w-5xl flex-col">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-vx-border pb-5">
              <div><p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-accent">Private writing workspace</p><h2 id="lyrics-editor-title" className="mt-1 font-vx text-3xl font-black">Focus lyrics</h2><p className="mt-2 text-sm text-vx-fg-muted">Edits use the same revision-safe private autosave as Custom.</p></div>
              <button type="button" onClick={close} className="min-h-11 rounded-full border border-vx-border px-5 font-bold">Done</button>
            </header>
            <div className="mt-5 flex flex-wrap gap-2" aria-label="Song structure labels">
              {MUSIC_STRUCTURE_LABELS.map((label) => <button key={label} type="button" onClick={() => insert(label)} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-border-boost">{label}</button>)}
            </div>
            <div className="mt-3">
              <button type="button" onClick={findReferences} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-border-boost">Find rhyme &amp; line references</button>
            </div>
            {references ? (
              <aside aria-label="Writing references" className="mt-4 rounded-2xl border border-vx-border bg-vx-panel p-4 text-sm">
                {references.anchor ? (
                  <>
                    <p><strong>Reference word:</strong> {references.anchor}</p>
                    <p className="mt-2 text-vx-fg-muted"><strong className="text-vx-fg">Rhymes:</strong> {references.rhymes.length ? references.rhymes.join(' · ') : 'No curated rhyme family yet—use the prompts below.'}</p>
                    <ul className="mt-3 space-y-2 text-vx-fg-muted">{references.lineStarters.map((line) => <li key={line}>{line}</li>)}</ul>
                  </>
                ) : <p role="status" className="text-vx-fg-muted">Select a word or place the cursor after one, then try again.</p>}
              </aside>
            ) : null}
            <section aria-label="Edit selected lyrics" className="mt-4 rounded-2xl border border-vx-border bg-vx-panel p-4">
              <h3 className="font-bold">Edit only the selected lines</h3>
              <p className="mt-1 text-sm text-vx-fg-muted">Select text below, describe the change, then review a replacement in Music. Surrounding lyrics cannot change.</p>
              <label className="mt-3 block text-sm font-bold">Change request<textarea value={selectionRequest} onChange={(event) => setSelectionRequest(event.target.value)} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} rows={2} className="mt-1 w-full rounded-xl border border-vx-border bg-vx-base px-3 py-2 font-normal" /></label>
              {selectionError ? <p role="alert" className="mt-2 text-sm text-vx-danger">{selectionError}</p> : null}
              <button type="button" onClick={editSelection} disabled={!selectionRequest.trim() || assistantBusy} className="mt-3 min-h-10 rounded-full border border-vx-accent px-4 text-sm font-bold disabled:opacity-40">{assistantBusy ? 'Preparing Chat draft…' : 'Edit selected lines in Chat'}</button>
            </section>
            <label className="mt-5 flex min-h-[55dvh] flex-1 flex-col">
              <span className="flex items-center justify-between gap-4 text-sm font-bold"><span>Original lyrics or structure</span><span className="font-vx-mono text-xs text-vx-fg-faint">{value.length}/{maxLength}</span></span>
              <textarea ref={editor} value={value} onChange={(event) => onChange(event.target.value)} maxLength={maxLength} placeholder={'[Verse]\nShape your own words here'} className="mt-2 min-h-[55dvh] w-full flex-1 resize-none rounded-2xl border border-vx-border-boost bg-vx-panel px-5 py-4 font-vx-mono text-base leading-8 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
            </label>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

