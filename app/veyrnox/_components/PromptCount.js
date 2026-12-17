'use client';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { GENERATION_PROMPT_MAX } from '../../../lib/generationPromptLimits.js';

/** How much of the chosen model's prompt limit these words use. The gateway counts the same trimmed text. */
export function promptUse(prompt, model) {
  const used = String(prompt || '').trim().length, max = model?.promptMax || GENERATION_PROMPT_MAX;
  return { used, max, over: used > max };
}

const format = locale => value => Number(value).toLocaleString(localeTag(locale));

/** Used / limit, always on screen. The text field points at `id`, so a screen reader hears the count with the field. */
export function PromptCount({ t, locale, id, used, max, className = '' }) {
  const number = format(locale);
  return <p id={id} data-prompt-count className={`font-vx-mono vx-num text-xs ${used > max ? 'font-bold text-vx-danger' : 'text-vx-fg-muted'} ${className}`}>
    <bdi aria-hidden="true" dir="ltr">{`${number(used)} / ${number(max)}`}</bdi>
    <span className="sr-only">{t('public.PromptCount.used', { count: number(used), max: number(max) })}</span>
  </p>;
}

/** The one over-limit sentence, shared with Create's status line. */
export function promptOverText(t, locale, used, max) {
  const number = format(locale);
  return t('public.PromptCount.over', { over: number(used - max), max: number(max) });
}

/**
 * What a screen reader is told when the limit is crossed. It leaves out the overage, so typing on does not change it and it is
 * spoken once; choosing a model with another limit does change it, so that is spoken too.
 */
export function promptCrossedText(t, locale, max) {
  return t('public.PromptCount.crossed', { max: format(locale)(max) });
}

/** The words are kept whole; this says how far over they are, live for sight and once for a screen reader. Nothing while they fit. */
export function PromptOver({ t, locale, used, max, className = '' }) {
  if (used <= max) return null;
  return <p data-prompt-over className={`text-vx-danger ${className}`}>
    {promptOverText(t, locale, used, max)}
    <span role="alert" className="sr-only">{promptCrossedText(t, locale, max)}</span>
  </p>;
}
