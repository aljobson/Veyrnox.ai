'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { gatewayFetch } from '../../_lib/gateway';
import { VxAudio } from '../AudioBar';

/** The person's saved voices: pick one to speak with, listen back, or delete it. Preview links last five minutes. */
export function SavedVoices({ voices, selectedId, onSelect, onRemoved, onPreviewExpired, disabled }) {
  const { t } = useI18n();
  const [confirmingId, setConfirmingId] = useState('');
  const [removingId, setRemovingId] = useState('');
  const [error, setError] = useState('');

  async function remove(id) {
    setRemovingId(id);
    setError('');
    try {
      await gatewayFetch('/own-voices', { method: 'DELETE', body: JSON.stringify({ id }) });
      onRemoved(id);
    } catch { setError(t('app.myVoice.error.remove')); }
    finally { setRemovingId(''); setConfirmingId(''); }
  }

  return (
    <fieldset className="rounded-2xl border border-vx-border bg-vx-panel p-5 sm:p-6">
      <legend className="sr-only">{t('app.myVoice.saved')}</legend>
      <h2 aria-hidden="true" className="text-xl font-black">{t('app.myVoice.saved')}</h2>
      <ul className="mt-4 divide-y divide-vx-border">
        {voices.map((voice) => (
          <li key={voice.id} className="flex flex-wrap items-center gap-3 py-3">
            <label className="flex min-h-11 min-w-0 flex-1 basis-40 cursor-pointer items-center gap-3 font-bold">
              <input type="radio" name="own-voice" checked={selectedId === voice.id} disabled={disabled} onChange={() => onSelect(voice.id)} className="h-5 w-5 shrink-0 accent-vx-accent" />
              <span className="break-words">{voice.name}</span>
            </label>
            <VxAudio preload="none" src={voice.preview_url} onError={onPreviewExpired} aria-label={`${t('app.myVoice.preview')}: ${voice.name}`} className="h-11 w-full sm:w-64" />
            <button type="button" disabled={disabled || Boolean(removingId)} onClick={() => (confirmingId === voice.id ? remove(voice.id) : setConfirmingId(voice.id))} onBlur={() => setConfirmingId('')} aria-label={`${confirmingId === voice.id ? t('app.myVoice.removeConfirm') : t('app.myVoice.remove')}: ${voice.name}`} className="min-h-11 px-2 text-sm font-bold text-vx-danger underline disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-vx-accent">
              {confirmingId === voice.id ? t('app.myVoice.removeConfirm') : t('app.myVoice.remove')}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-vx-danger">{error}</p>}
    </fieldset>
  );
}
