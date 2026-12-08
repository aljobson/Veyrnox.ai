'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { ControlPopover } from '../create/ControlPopover';
import { MusicCreateIcon } from './MusicCreateIcon';
import { MusicLyricistProfiles } from './MusicLyricistProfiles';
import { LyricsFocusEditor } from './LyricsFocusEditor';
import { insertMusicStructureLabel, MUSIC_STRUCTURE_LABELS, MUSIC_LYRIC_ASSISTANT_REQUEST_MAX } from './musicWriting';
export function MusicLyricsToolbar({ value, onChange, maxLength, editor, assistant, onExpandStyle, disabled }) {
  const { t } = useI18n();
  const [selectionRequest, setSelectionRequest] = useState('');
  const [selectionError, setSelectionError] = useState('');
  function insert(label) {
    const start = editor.current?.selectionStart ?? value.length;
    const end = editor.current?.selectionEnd ?? start;
    const prefix = insertMusicStructureLabel(value.slice(0, start), label, maxLength - (value.length - end));
    if (prefix === value.slice(0, start)) return;
    const next = prefix + value.slice(end);
    if (next.length <= maxLength) onChange(next);
    window.requestAnimationFrame(() => { editor.current?.focus(); editor.current?.setSelectionRange(prefix.length, prefix.length); });
  }
  function editSelection() {
    const start = editor.current?.selectionStart, end = editor.current?.selectionEnd;
    if (!(end > start) || !value.slice(start, end).trim()) { setSelectionError(t('app.music.suno.selectLines')); return; }
    setSelectionError('');
    assistant.openSelectionAssistant({ start, end, request: selectionRequest });
  }
  return <div className="flex flex-wrap gap-2">
    <ControlPopover closeLabel={t('authGate.close')} icon="treeStructure" label={t('app.music.suno.structure')} iconOnly disabled={disabled}><div className="flex flex-wrap gap-2">{MUSIC_STRUCTURE_LABELS.map(label => <button key={label} type="button" onClick={() => insert(label)} className="min-h-11 rounded-full border border-vx-border px-3">{label}</button>)}</div></ControlPopover>
    <ControlPopover closeLabel={t('authGate.close')} icon="chat" label={t('app.music.suno.coWrite')} iconOnly disabled={disabled}>
      <p className="mb-3 text-xs text-vx-fg-muted">{t('app.music.suno.noAutoSend')}</p>
      <label className="block text-sm">{t('app.music.suno.chatRequest')}<textarea value={assistant.assistantRequest} onChange={event => assistant.setAssistantRequest(event.target.value)} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} rows={3} className="mt-2 w-full rounded-xl border border-vx-border bg-vx-base p-3" /></label>
      <MusicLyricistProfiles selectedId={assistant.lyricistProfileId} onSelect={assistant.setLyricistProfileId} />
      {assistant.assistantError ? <p role="alert">{assistant.assistantError}</p> : null}
      <button type="button" onClick={assistant.openLyricAssistant} disabled={!assistant.assistantRequest.trim() || assistant.assistantBusy || disabled} className="mt-2 min-h-11 rounded-full border border-vx-border px-3 disabled:opacity-40">{t('app.music.suno.openAssistant')}</button>
    </ControlPopover>
    <ControlPopover closeLabel={t('authGate.close')} icon="textLines" label={t('app.music.suno.editLines')} iconOnly disabled={disabled}>
      <label className="block text-sm">{t('app.music.suno.chatRequest')}<textarea value={selectionRequest} onChange={event => setSelectionRequest(event.target.value)} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} rows={2} className="mt-2 w-full rounded-xl border border-vx-border bg-vx-base p-3" /></label>
      {selectionError ? <p role="alert">{selectionError}</p> : null}
      <button type="button" onClick={editSelection} disabled={!selectionRequest.trim() || assistant.assistantBusy || disabled} className="min-h-11 px-3">{t('app.music.suno.editLines')}</button>
    </ControlPopover>
    <LyricsFocusEditor value={value} onChange={onChange} maxLength={maxLength} onSelectionAssistant={assistant.openSelectionAssistant} assistantBusy={assistant.assistantBusy || disabled} />
    {onExpandStyle && <button type="button" onClick={onExpandStyle} aria-label={t('app.music.suno.expandStyle')} className="grid h-11 w-11 place-items-center rounded-full border border-vx-border"><MusicCreateIcon name="wand" /></button>}
  </div>;
}
