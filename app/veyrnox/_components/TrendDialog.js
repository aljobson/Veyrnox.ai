'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { writeStudioDraft } from '../_lib/landingDraft';
import { trendDraft } from '../_lib/trends';
import { Icon } from './Icon';
import { Modal } from './Modal';
import styles from './TrendGallery.module.css';

const draftStatus = { idle: '', loading: 'loading', error: 'error' };

export function TrendDialog({ item, model, close, t, returnPath }) {
  const panel = useRef(null);
  const router = useRouter();
  const [status, setStatus] = useState(draftStatus.idle);
  async function openDraft() {
    setStatus(draftStatus.loading);
    try {
      const { gatewayFetch } = await import('../_lib/gateway');
      if (!panel.current) return;
      const { prompt } = await gatewayFetch('/trends/' + item.id + '/draft', { promptOnAuth: false, cache: 'no-store' });
      if (!panel.current) return;
      const draft = trendDraft(item, model, prompt);
      if (!draft || !writeStudioDraft(window.sessionStorage, draft)) {
        setStatus(draftStatus.error);
        return;
      }
      const params = new URLSearchParams({ model: publicModelId(draft.model), duration: draft.durationSeconds + 's' });
      if (draft.aspect) params.set('aspect', draft.aspect);
      router.push('/app/create?' + params);
    } catch (error) {
      if (!panel.current) return;
      if (error.status !== 401) { setStatus(draftStatus.error); return; }
      setStatus(draftStatus.idle);
      // Email and OAuth sign-ins leave the page. Restore just the public
      // selection, never prompt text or an instruction to start a job.
      const params = new URLSearchParams({ trend: item.id });
      const returnTo = (returnPath || window.location.pathname) + '?' + params;
      window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail: { mode: 'sign_in', returnTo } }));
    }
  }
  return (
    <Modal aria-labelledby="trend-name" onCancel={close}>
      <div className={styles.modal} ref={panel}>
        <button className={styles.close} type="button" aria-label={t('ui.close')} onClick={close}><Icon name="close" size={21} /></button>
        {item.playable
          ? <video src={'/trends/' + item.id + '.mp4'} poster={'/trends/' + item.id + '.webp'} controls autoPlay muted loop playsInline />
          : <img src={'/trends/' + item.id + '.webp'} alt="" />}
        <div className={styles.detail}>
          <h2 id="trend-name">{item.name}</h2>
          {model ? <>
            <p>{model.name} · {item.draftSeconds}s · {model.aspects ? item.aspect : t('presets.cat.YOUR PHOTO')}</p>
            <p>{item.adapted ? t('trends.adaptedHelp') : t('trends.draftHelp')}</p>
            <button type="button" disabled={status === draftStatus.loading} onClick={openDraft}>{t('trends.open')}</button>
            {status === draftStatus.error && <p role="alert">{t('recovery.retry')}</p>}
          </> : <p>{t('trends.previewHelp')}</p>}
        </div>
      </div>
    </Modal>
  );
}
