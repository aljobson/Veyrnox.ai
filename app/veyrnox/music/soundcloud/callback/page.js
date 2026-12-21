'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { Main } from '../../../_components/Main';
import { gatewayFetch } from '../../../_lib/gateway';
import { returnPath, SOUNDCLOUD_RETURN_KEY, soundcloudErrorKey } from '../../../_components/music/musicSoundcloudForm';

/** SoundCloud sends the person back here. The code is used once, for the same signed-in session, and leaves the address bar first. */
export default function SoundcloudCallbackPage() {
  const { t } = useI18n();
  const startedRef = useRef(false);
  const [back, setBack] = useState('/app/music/library');
  const [failed, setFailed] = useState('');

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const query = new URL(window.location.href).searchParams;
    const code = query.get('code');
    const state = query.get('state');
    window.history.replaceState(null, '', window.location.pathname);
    const path = returnPath(window.sessionStorage.getItem(SOUNDCLOUD_RETURN_KEY));
    window.sessionStorage.removeItem(SOUNDCLOUD_RETURN_KEY);
    const finish = async () => {
      if (!code || !state) throw Object.assign(new Error('soundcloud_sign_in_expired'), { code: 'soundcloud_sign_in_expired' });
      await gatewayFetch('/music/soundcloud/callback', { method: 'POST', body: JSON.stringify({ code, state }) });
    };
    finish().then(() => window.location.replace(path)).catch(error => { setBack(path); setFailed(soundcloudErrorKey(error?.code)); });
  }, []);

  return <Main className="grid min-h-screen place-items-center bg-vx-base px-6 text-vx-fg">
    <div className="max-w-sm text-center">
      <p role={failed ? 'alert' : 'status'} className="text-sm leading-6">{t(failed || 'app.music.soundcloud.finishing')}</p>
      {failed ? <Link href={back} className="mt-4 inline-flex min-h-11 items-center text-sm font-bold underline">{t('app.music.soundcloud.back')}</Link> : null}
    </div>
  </Main>;
}
