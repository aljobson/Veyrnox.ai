'use client';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { OWN_VOICE_LIMIT } from '../../../../lib/ownVoices.js';
import { getStoredSession, onSessionChange } from '../../../lib/authClient';
import { gatewayFetchFresh } from '../../_lib/gateway';
import { Button } from '../Button';
import { SavedVoices } from './SavedVoices';
import { SaveVoicePanel } from './SaveVoicePanel';
import { SpeakPanel } from './SpeakPanel';

const EMPTY = { status: 'loading', voices: [], offer: null };

/** With the switch off (`open` false) the page only lists and deletes, so consent can always be withdrawn. */
export function OwnVoiceStudio({ open }) {
  const { t } = useI18n();
  const [userId, setUserId] = useState(undefined);
  const [data, setData] = useState(EMPTY);
  const [selectedId, setSelectedId] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await gatewayFetchFresh('/own-voices');
      setData({ status: 'ready', voices: result.voices, offer: result.offer });
    } catch { setData((current) => ({ ...current, status: current.status === 'ready' ? 'ready' : 'error' })); }
  }, []);

  useEffect(() => {
    const update = () => setUserId(getStoredSession()?.user?.id || null);
    update();
    return onSessionChange(update);
  }, []);
  // Another account must never see the previous one's voices.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(EMPTY);
    setSelectedId('');
    if (userId) void load();
  }, [userId, load]);

  const { status, voices, offer } = data;
  const selected = voices.find((voice) => voice.id === selectedId) || voices[0] || null;
  function addVoice(voice) {
    setData((current) => ({ ...current, voices: [voice, ...current.voices.filter((item) => item.id !== voice.id)] }));
    setSelectedId(voice.id);
  }
  const dropVoice = (id) => setData((current) => ({ ...current, voices: current.voices.filter((voice) => voice.id !== id) }));

  return (
    <>
      <header className="max-w-3xl">
        <h1 className="vx-display text-[42px] leading-[0.95] sm:text-[60px]">{t('app.myVoice.title')}</h1>
        <p className="mt-4 text-base leading-7 text-vx-fg-body">{t('app.myVoice.intro')}</p>
      </header>
      <div className="mt-8 space-y-6">
        {userId === null && <Button type="button" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))} className="min-h-11">{t('app.voiceClone.signInAction')}</Button>}
        {userId && status === 'loading' && <p role="status" className="text-sm text-vx-fg-muted">{t('app.myVoice.loading')}</p>}
        {userId && status === 'error' && <div role="alert" className="text-sm text-vx-danger">{t('app.myVoice.error.load')} <button type="button" onClick={load} className="min-h-11 font-bold underline">{t('app.hardPaywall.retry')}</button></div>}
        {userId && status === 'ready' && <>
          {selected && <SavedVoices voices={voices} selectedId={selected.id} onSelect={setSelectedId} onRemoved={dropVoice} onPreviewExpired={load} />}
          {!open && <p role="status" className="text-sm text-vx-fg-muted">{t('app.myVoice.closed')}</p>}
          {open && selected && <SpeakPanel voice={selected} offer={offer} onPriceChanged={load} />}
          {open && voices.length < OWN_VOICE_LIMIT && <SaveVoicePanel onSaved={addVoice} />}
          {open && voices.length >= OWN_VOICE_LIMIT && <p className="text-sm text-vx-fg-muted">{t('app.myVoice.error.limit')}</p>}
        </>}
      </div>
    </>
  );
}
