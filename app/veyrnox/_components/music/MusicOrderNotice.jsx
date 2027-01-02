'use client';

import { useI18n } from '../../../../components/I18nProvider';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';

/** Why a paid order is not under way: this browser could not keep it, or its answer never came. */
export function MusicOrderNotice({ order: { lost, unsaved, startOver }, busy, onSend }) {
  const { t, locale } = useI18n();
  if (unsaved) return <p role="alert" className="mt-4 rounded-xl border border-vx-danger/40 bg-vx-danger/10 p-3 text-sm text-vx-danger">{t('app.music.suno.err.storage_unavailable')}</p>;
  if (!lost) return null;
  const when = new Date(lost.at).toLocaleString(localeTag(locale), { dateStyle: 'medium', timeStyle: 'short' });
  const price = t(pluralKey(t, locale, 'app.music.suno.credits', lost.credits), { count: lost.credits });
  const confirmStartOver = () => { if (window.confirm(t('app.music.suno.startOverWarning'))) startOver(); };
  return (
    <section className="mt-6 rounded-2xl border border-vx-border bg-vx-base p-4">
      <div role="alert" className="space-y-2 text-sm leading-6 text-vx-fg-body">
        <h3 className="text-base font-bold text-vx-fg">{t('app.music.video.pending.title')}</h3>
        {lost.text ? <p className="line-clamp-4 whitespace-pre-line break-words">“{lost.text}”</p> : null}
        <p>{t('app.music.video.pending.help', { when })}</p>
        {lost.unclear && !busy ? <p>{t('app.music.video.pending.unclear')}</p> : null}
      </div>
      <button type="button" onClick={onSend} disabled={busy} className="mt-4 min-h-11 w-full rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:opacity-40">{busy ? t('app.music.video.pending.checking') : `${t('app.music.video.pending.retry')} · ${price}`}</button>
      {lost.unclear ? <button type="button" onClick={confirmStartOver} disabled={busy} className="mt-3 min-h-11 w-full rounded-full border border-vx-border px-5 font-bold disabled:opacity-40">{t('app.music.suno.startOver')}</button> : null}
    </section>
  );
}
