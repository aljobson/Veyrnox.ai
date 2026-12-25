'use client';
import { useI18n } from '../../../components/I18nProvider';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { tOr } from '../../../lib/i18n/translate.mjs';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from './Button';
import { Icon } from './Icon';
import { CHARACTER_GROUPS } from '../_lib/character';
import { characterOptionLabel } from '../_lib/characterOptions';

function SelectedTraits({ id, picked, onRemove, onClear }) {
  const { t } = useI18n();
  return (
    <div id={id} className="rounded-2xl border border-vx-border bg-vx-base p-3">
      <ul className="flex max-h-[min(10rem,20dvh)] flex-wrap gap-1.5 overflow-y-auto">
        {picked.map(({ group, value }) => {
          const label = `${tOr(t, `app.data.character.${group.id}`, group.label)}: ${characterOptionLabel(group.id, value)}`;
          return (
            <li key={group.id}>
              <button type="button" onClick={() => onRemove(group.id, '')} aria-label={t('app.oddlings.removeTrait', { label })} className="inline-flex items-center gap-1.5 rounded-full bg-vx-fg/[0.07] px-2.5 py-1.5 text-xs text-vx-fg-body hover:text-vx-fg pointer-coarse:min-h-11">
                {label}<Icon name="close" size={12} />
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={onClear} className="mt-2 text-xs font-semibold text-vx-fg-muted underline pointer-coarse:min-h-11">{t("app.oddlings.catalog.clear")}</button>
    </div>
  );
}

function CreditWarning({ insufficient, message }) {
  const { t } = useI18n();
  return (
    <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-vx-money/40 bg-vx-money/[0.08] px-3 py-2">
      <p className="text-xs leading-snug text-vx-fg-body"><strong className="text-vx-money">{insufficient ? t("app.oddlings.insufficient") : t("app.oddlings.low")}</strong> {message}</p>
      <Link href="/app/credits" className="shrink-0 rounded-full bg-vx-money px-3 py-1.5 text-xs font-extrabold text-vx-money-ink hover:brightness-110">{t("app.oddlings.getCredits")}</Link>
    </div>
  );
}

/** The bar under the builder: what is selected, Surprise me, and the one primary action with its live price. */
export function OddlingActionBar({ mode, picks, onPick, onClear, onSurprise, onContinue, handingOff, cost, modelName, creditWarning, notice }) {
  const { t, locale } = useI18n();
  const [showSelected, setShowSelected] = useState(false);
  const picked = CHARACTER_GROUPS.flatMap((group) => picks[group.id] ? [{ group, value: picks[group.id] }] : []);
  const count = locale === 'en' ? picked.length : picked.length.toLocaleString(localeTag(locale));
  const portrait = mode === 'portrait';
  const selectedOpen = portrait && showSelected && picked.length > 0;
  const action = handingOff === 'create' ? t("app.oddlings.opening")
    : cost == null ? t("app.oddlings.checkingPrice")
      : portrait ? t("app.oddlings.generatePortrait") : t("app.oddlings.animate");
  return (
    <div className="sticky bottom-0 z-20 space-y-2 border-t border-vx-border bg-vx-panel/95 p-3 backdrop-blur-sm lg:static lg:rounded-b-3xl">
      {notice && <p data-testid="oddling-notice" role="status" className="rounded-xl border border-vx-accent/30 bg-vx-accent/[0.06] px-3 py-2 text-xs text-vx-accent">{notice}</p>}
      {creditWarning && <CreditWarning {...creditWarning} />}
      {selectedOpen && <SelectedTraits id="oddling-selected" picked={picked} onRemove={onPick} onClear={onClear} />}
      <div className="flex flex-wrap items-center gap-2">
        {portrait && (
          <>
            <button type="button" aria-expanded={selectedOpen} aria-controls={selectedOpen ? 'oddling-selected' : undefined} disabled={!picked.length} onClick={() => setShowSelected((current) => !current)} className="min-h-12 shrink-0 rounded-full bg-vx-fg/[0.07] px-3 text-sm font-bold text-vx-fg hover:bg-vx-fg/[0.12] disabled:opacity-50">{t('app.oddlings.selected', { count })}</button>
            <button type="button" onClick={onSurprise} aria-label={t("app.oddlings.surprise")} title={t("app.oddlings.surprise")} className="grid size-12 shrink-0 place-items-center rounded-full bg-vx-fg text-vx-base hover:opacity-90"><Icon name="shuffle" size={20} /></button>
          </>
        )}
        <Button type="button" size="md" cost={cost} disabled={cost == null || !!handingOff} aria-busy={!!handingOff} data-assistant-target="oddlings.continue" onClick={onContinue} className="min-h-12 max-w-full flex-auto justify-between !gap-2 !px-4 leading-tight [&>.vx-num]:whitespace-nowrap">{action}</Button>
      </div>
      <p className="text-balance text-center text-xs text-vx-fg-faint">{modelName ? `${modelName} · ` : ''}{t("app.oddlings.opensCreate")}</p>
    </div>
  );
}
