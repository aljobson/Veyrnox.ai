'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { OWN_VOICE_NAME_MAX } from '../../../../lib/ownVoices.js';
import { gatewayFetch, makeIdempotencyKey } from '../../_lib/gateway';
import { ownVoiceErrorKey, ownVoiceFileOk, saveOwnVoice } from '../../_lib/ownVoiceClient';
import { Button } from '../Button';
import { VxAudio } from '../AudioBar';
import { OwnVoiceRecorder } from './OwnVoiceRecorder';

/** Record or choose one clip, name it, confirm it is your own voice, save. */
export function SaveVoicePanel({ onSaved }) {
  const { t } = useI18n();
  const [file, setFile] = useState(null);
  const [name, setName] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef(null);
  const pending = useRef(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  // A new clip needs its own confirmation and its own save attempt.
  function takeClip(next) { attempt.current = null; setFile(next); setConfirmed(false); setError(''); }
  function chooseFile(event) {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next) return;
    if (ownVoiceFileOk(next)) takeClip(next); else setError(t('app.myVoice.error.file'));
  }

  async function save(event) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!file || !cleanName || !confirmed || saving) return;
    setSaving(true);
    setError('');
    if (attempt.current?.name !== cleanName) attempt.current = { name: cleanName, key: makeIdempotencyKey() };
    const { key } = attempt.current;
    try {
      const voice = await saveOwnVoice({
        file, name: cleanName, idempotencyKey: key, request: gatewayFetch,
        releaseId: pending.current && pending.current.key !== key ? pending.current.id : null,
        onPending: (id) => { pending.current = id ? { id, key } : null; },
      });
      pending.current = null;
      takeClip(null);
      setName('');
      onSaved(voice);
    } catch (reason) {
      const code = reason?.code || reason?.message;
      if (['voice_duration_invalid', 'voice_upload_expired'].includes(code)) attempt.current = null;
      setError(t(ownVoiceErrorKey(code, 'save')));
    } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} aria-labelledby="save-voice-title" className="rounded-2xl border border-vx-border bg-vx-panel p-5 sm:p-6">
      <h2 id="save-voice-title" className="text-xl font-black">{t('app.myVoice.addTitle')}</h2>
      <p className="mt-2 max-w-prose text-sm leading-6 text-vx-fg-muted">{t('app.myVoice.recordHint')}</p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <OwnVoiceRecorder disabled={saving} onRecorded={takeClip} onError={setError} />
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-vx-border px-5 text-sm font-extrabold hover:border-vx-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-vx-accent">
          {t('app.myVoice.upload')}
          <input type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" disabled={saving} onChange={chooseFile} className="sr-only" />
        </label>
      </div>
      {file && (
        <div className="mt-5 space-y-5 border-t border-vx-border pt-5">
          <VxAudio src={preview} aria-label={t('app.myVoice.preview')} className="w-full" />
          <label className="block text-sm font-bold">{t('app.myVoice.name')}
            <input value={name} maxLength={OWN_VOICE_NAME_MAX} disabled={saving} onChange={(event) => setName(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-vx-field bg-vx-base px-4 font-normal focus-visible:outline-2 focus-visible:outline-vx-accent" />
          </label>
          <label className="flex items-start gap-3 text-sm leading-6">
            <input type="checkbox" checked={confirmed} disabled={saving} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-vx-accent" />
            <span>{t('app.myVoice.consent')}</span>
          </label>
          <Button type="submit" disabled={!name.trim() || !confirmed || saving} className="min-h-11">{saving ? t('app.myVoice.saving') : t('app.myVoice.save')}</Button>
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-vx-danger">{error}</p>}
    </form>
  );
}
