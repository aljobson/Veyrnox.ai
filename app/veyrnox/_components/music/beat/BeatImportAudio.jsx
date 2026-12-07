'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { getStoredUserId } from '../../../../lib/authClient';
import { listDeviceLibrary, loadDeviceLibrary } from '../../../_lib/deviceLibrary.mjs';
import { IMPORT_AUDIO_ACCEPT, importAudioFile } from '../../../_lib/music/importAudioTake.js';
import { button } from './beatStyles';

/** Puts the user's own audio (a file, or one saved in their Library on this device) on the Takes shelf. */
export default function BeatImportAudio({ announce }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false), [saved, setSaved] = useState([]);
  useEffect(() => {
    let live = true;
    listDeviceLibrary(getStoredUserId() || 'guest').then(rows => live && setSaved(rows.filter(row => row.kind === 'audio'))).catch(() => {});
    return () => { live = false; };
  }, []);
  async function bring(read) {
    setBusy(true);
    try { const take = await importAudioFile(await read()); announce(t('app.music.beat.import.done', { name: take.label })); }
    catch (e) { announce(e.message); }
    finally { setBusy(false); }
  }
  function chosen(event) {
    const [file] = event.target.files; event.target.value = '';
    if (file) void bring(async () => file);
  }
  const fromLibrary = row => bring(async () => {
    const { blob, label } = await loadDeviceLibrary(getStoredUserId() || 'guest', row.id);
    return Object.assign(blob, { name: blob.name || label });
  });
  return <div className="space-y-2">
    <label className={`${button} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-vx-accent ${busy ? 'opacity-60' : ''}`}>
      {busy ? t('app.music.beat.import.busy') : t('app.music.beat.import.file')}
      <input className="sr-only" type="file" accept={IMPORT_AUDIO_ACCEPT} disabled={busy} onChange={chosen} />
    </label>
    {saved.length > 0 && <div><p className="text-xs text-vx-fg-muted">{t('app.music.beat.import.fromLibrary')}</p>
      <ul className="mt-1 flex flex-wrap gap-2">{saved.map(row => <li key={row.id}>
        <button type="button" className={button} disabled={busy} aria-label={t('app.music.beat.import.useLabel', { name: row.label })} onClick={() => fromLibrary(row)}>{row.label}</button>
      </li>)}</ul></div>}
  </div>;
}
