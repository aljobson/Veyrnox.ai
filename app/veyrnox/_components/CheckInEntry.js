'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';

export function CheckInEntry() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const receive = (event) => {
      if (event.detail?.user === getStoredUserId()) setEnabled(!!event.detail.status);
    };
    const sync = () => {
      setEnabled(false);
      window.dispatchEvent(new Event('veyrnox:checkin-status-request'));
    };
    window.addEventListener('veyrnox:checkin-status', receive);
    const unsubscribe = onSessionChange(sync);
    sync();
    return () => { unsubscribe(); window.removeEventListener('veyrnox:checkin-status', receive); };
  }, []);
  return enabled ? <button type="button" className="mt-4 min-h-11 rounded-full border border-vx-border px-5 text-sm font-bold"
    onClick={() => window.dispatchEvent(new Event('veyrnox:checkin-open'))}>{t('checkin.entry')}</button> : null;
}
