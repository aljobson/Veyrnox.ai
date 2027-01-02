'use client';

import { useI18n } from '../../../../components/I18nProvider';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';

const BUTTON = 'min-h-11 w-full rounded-full px-5 py-2 font-bold disabled:opacity-40';

/** Why a paid order is not under way: this browser could not keep it, or its answer never came. */
export function MusicOrderNotice({ order, busy, onSend }) {
  const { lost, storageBlocked, noticeTitle, startOver } = order;
  const { t, locale } = useI18n();
  const blocked = storageBlocked ? <p role="alert" className="mt-4 rounded-xl border border-vx-danger/40 bg-vx-danger/10 p-3 text-sm text-vx-danger">{t('app.music.suno.err.storage_unavailable')}</p> : null;
  if (!lost) return blocked;
  const when = new Date(lost.at).toLocaleString(localeTag(locale), { dateStyle: 'medium', timeStyle: 'short' });
  const price = t(pluralKey(t, locale, 'app.music.suno.credits', lost.credits), { count: lost.credits });
  const confirmStartOver = () => { if (window.confirm(t('app.music.suno.order.startOverWarning'))) startOver(); };
  return (
    <section className="mt-6 rounded-2xl border border-vx-border bg-vx-base p-4">
      <div role="alert" className="space-y-2 text-sm leading-6 text-vx-fg-body">
        <h3 ref={noticeTitle} tabIndex={-1} className="text-base font-bold text-vx-fg outline-none">{t('app.music.video.pending.title')}</h3>
        <p>{t('app.music.suno.order.lost', { when })}</p>
        {lost.repeated && !busy ? <p>{t('app.music.video.pending.unclear')}</p> : null}
      </div>
      {lost.text ? <p tabIndex={0} className="mt-3 max-h-36 overflow-y-auto whitespace-pre-line break-words rounded-xl border border-vx-border p-3 text-sm leading-6 text-vx-fg-body">{lost.text}</p> : null}
      {blocked}
      <button type="button" onClick={onSend} disabled={busy} className={`${BUTTON} mt-4 bg-vx-accent text-vx-accent-ink`}>{busy ? t('app.music.video.pending.checking') : `${t('app.music.video.pending.retry')} · ${price}`}</button>
      {lost.repeated ? <button type="button" onClick={confirmStartOver} disabled={busy} className={`${BUTTON} mt-3 border border-vx-border`}>{t('app.music.suno.startOver')}</button> : null}
    </section>
  );
}
