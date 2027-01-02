'use client';
import { useI18n } from '../../../components/I18nProvider';
import { localeTag } from '../../../lib/i18n/locales.mjs';

import { OddlingStage } from './OddlingStage';
import { chip } from './oddlingStyles';

/** The passports saved on this browser. */
export function OddlingHistory({ items, highlightedId, onLoad }) {
  const { t, locale } = useI18n();
  if (!items.length) {
    return (
      <div className="mt-8 rounded-2xl border border-dashed border-vx-border p-12 text-center">
        <h2 className="text-xl font-extrabold">{t("app.oddlings.noPassports")}</h2>
        <p className="mt-2 text-sm text-vx-fg-muted">{t("app.oddlings.saveHelp")}</p>
      </div>
    );
  }
  return (
    // A column needs room in the studio's section (the @container) as well as a wide window: the builder beside it can take most of that window.
    <div className="mt-6 grid gap-4 sm:@xs:grid-cols-2 2xl:@lg:grid-cols-3">
      {items.map((item) => (
        <article key={item.id} data-saved-passport-id={item.id} data-assistant-target={highlightedId === item.id ? 'oddlings.saved' : undefined} className="scroll-mt-24 overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
          <div className="bg-[radial-gradient(90%_80%_at_50%_45%,#6a7488,#343a48_62%,#232733)]"><OddlingStage picks={item.picks} focus="head" className="h-52 w-full" /></div>
          <div className="p-5">
          <span className="text-sm font-semibold text-vx-accent">{t("app.oddlings.savedPassport")}</span>
          <h2 className="mt-2 break-words text-xl font-extrabold">{item.name}</h2>
          <p className="mt-2 text-xs leading-relaxed text-vx-fg-muted">{item.picks.oddling_obsession || t("app.oddlings.noPremise")}</p>
          <p className="mt-4 font-vx-mono text-xs text-vx-fg-faint">{new Intl.DateTimeFormat(localeTag(locale), { dateStyle: 'medium', timeStyle: 'short' }).format(item.savedAt)}</p>
          <button type="button" onClick={() => onLoad(item)} className={`${chip(true)} mt-4`}>{t("app.oddlings.loadEdit")}</button>
          </div>
        </article>
      ))}
    </div>
  );
}
