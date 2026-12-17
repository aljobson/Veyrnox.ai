'use client';

import { useState } from 'react';
import { PromptBox } from '../../PromptBox';
import { useI18n } from '../../../../../components/I18nProvider';
import { localeTag } from '../../../../../lib/i18n/locales.mjs';
import { pluralKey } from '../../../../../lib/i18n/translate.mjs';
import { errorKey } from '../../../_lib/music/video/errors.mjs';
import { limitText } from '../../../_lib/music/video/promptRules.mjs';

export const PRIMARY = 'vx-press inline-flex min-h-11 items-center justify-center rounded-xl bg-vx-accent px-4 font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-not-allowed disabled:opacity-40';
export const SECONDARY = 'vx-press inline-flex min-h-11 items-center justify-center rounded-xl border border-vx-border-boost px-3 font-bold text-vx-fg hover:border-vx-fg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:opacity-40';
export const CARD = 'rounded-2xl border border-vx-border bg-vx-panel';
export const FIELD = 'w-full rounded-xl border border-vx-field bg-vx-base px-4 py-3 text-vx-fg placeholder:text-vx-fg-faint focus-visible:outline-2 focus-visible:outline-vx-accent aria-invalid:border-vx-danger';

/** Words and numbers in the reader's language. */
export function useVideoText() {
  const { t, locale } = useI18n();
  const tag = localeTag(locale);
  const number = (value) => Number(value).toLocaleString(tag);
  return {
    t, tag, number,
    credits: (count) => t(pluralKey(t, locale, 'app.music.video.credits', count), { count: number(count) }),
    shots: (list) => new Intl.ListFormat(tag, { type: 'conjunction' }).format(list.map((n) => t('app.music.video.shot', { n: number(n) }))),
    time: (ms) => `${number(Math.floor(ms / 60000))}:${(Math.floor(ms / 100) % 600 / 10).toLocaleString(tag, { minimumIntegerDigits: 2, minimumFractionDigits: 1, maximumFractionDigits: 1 })}`,
    date: (value) => new Date(value).toLocaleString(tag, { dateStyle: 'medium', timeStyle: 'short' }),
  };
}

export const Money = ({ children, className = '' }) => <span className={`whitespace-nowrap font-vx-mono font-bold text-vx-money ${className}`}>{children}</span>;

/** What went wrong and what to do; the wait a 429 or 503 asked for is said in seconds. */
export function VideoError({ error, onRetry, className = '' }) {
  const { t, number } = useVideoText();
  if (!error) return null;
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-3 rounded-xl border border-vx-danger/40 bg-vx-danger/10 p-4 text-sm text-vx-danger ${className}`}>
      <p className="min-w-0 flex-1">{t(errorKey(error))}{error.retryAfter ? ` ${t('app.music.video.waitSeconds', { count: number(error.retryAfter) })}` : ''}</p>
      {onRetry ? <button type="button" onClick={onRetry} className={SECONDARY}>{t('app.music.video.retry')}</button> : null}
    </div>
  );
}

export function VideoSignIn() {
  const { t } = useVideoText();
  return (
    <section className={`${CARD} p-8`}>
      <h2 className="font-vx text-2xl font-black">{t('app.music.video.signInTitle')}</h2>
      <p className="mt-3 text-vx-fg-body">{t('app.music.video.signInHelp')}</p>
      <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))} className={`${PRIMARY} mt-6`}>{t('oauth.signIn')}</button>
    </section>
  );
}

/** A text box with its limit, and the problem said beside it. */
export function VideoTextField({ id, label, help, value, max, rows = 3, onChange, onBlur, problem, placeholder, disabled, prompt = false }) {
  const { t, number } = useVideoText();
  // The text is never cut silently: a longer paste is shortened to the limit and the person is told so (MUSIC-VIDEO-FORM-01, A8).
  const [shortened, setShortened] = useState(false);
  const change = (raw) => { const next = limitText(raw, max); setShortened(next.cut); onChange(next.text); };
  const full = [...value].length >= max;
  return (
    <div>
      <label htmlFor={id} className="flex flex-wrap items-baseline justify-between gap-3 text-sm font-bold text-vx-fg-body">
        <span>{label}</span>
        {!prompt && <span id={`${id}-count`} className="font-vx-mono text-xs font-normal text-vx-fg-muted">{number([...value].length)}/{number(max)}</span>}
      </label>
      {prompt ? <PromptBox id={id} value={value} rows={rows} autoSize placeholder={placeholder} disabled={disabled} aria-invalid={problem ? true : undefined}
        aria-describedby={`${id}-count${problem ? ` ${id}-problem` : ''}`} onChange={event => change(event.target.value)} onBlur={onBlur}>
        <span id={`${id}-count`} className="ms-auto font-vx-mono text-xs text-vx-fg-muted">{number([...value].length)}/{number(max)}</span>
      </PromptBox> : <textarea id={id} value={value} rows={rows} placeholder={placeholder} disabled={disabled} aria-invalid={problem ? true : undefined}
        aria-describedby={`${id}-count${help ? ` ${id}-help` : ''}${problem ? ` ${id}-problem` : ''}`}
        onChange={(event) => change(event.target.value)} onBlur={onBlur} className={`${FIELD} mt-2 field-sizing-content max-h-96 resize-y`} style={{ minHeight: `${rows * 1.5 + 1.5}rem` }} />}
      {shortened ? <p role="status" className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.limit.shortened', { max: number(max) })}</p> : null}
      {full && !shortened ? <p className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.limit.reached', { max: number(max) })}</p> : null}
      {help ? <p id={`${id}-help`} className="mt-2 text-xs text-vx-fg-muted">{help}</p> : null}
      {problem ? <p id={`${id}-problem`} role="alert" className="mt-2 text-sm text-vx-danger">{problem}</p> : null}
    </div>
  );
}
