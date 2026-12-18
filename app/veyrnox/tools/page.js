import Link from 'next/link';
import { MarketingNav } from '../_components/NavBar';
import { Main } from '../_components/Main';
import { FooterForest } from '../_sections/footer';
import { listModelsForDetails } from '../_lib/modelPages';
import { guidedTools, toolGroups, toolNeeds } from '../_lib/tools';
import { OPEN_GRAPH_BASE } from '../../seo';
import { getT } from '../../../lib/i18n/server';
import { pageAlternates, openGraphLocale } from '../../../lib/i18n/metadata.mjs';
import { localizedHref } from '../../../lib/i18n/locales.mjs';
import { rich } from '../../../lib/i18n/rich';
import { Icon } from '../_components/Icon';
import { ToolIcon } from '../_components/ToolIcon';

// Per request, like /models: the catalog needs the Worker's service-role key
// and is cached for 5 minutes in lib/publicCatalog.
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { locale, t } = await getT();
  const alternates = pageAlternates(locale, '/tools');
  const description = t('tools.meta.description');
  return {
    title: t('tools.meta.title'),
    description,
    alternates,
    openGraph: { ...OPEN_GRAPH_BASE, title: t('tools.meta.ogTitle'), description, url: alternates.canonical, ...openGraphLocale(locale) },
  };
}

export default async function Tools() {
  const { locale, t } = await getT();
  // A task or group the catalog adds without a translation keeps its English words.
  const say = (key, fallback) => t.messages[key] ?? fallback;
  // The catalog being unreachable must leave a page, not a 500.
  let groups = [];
  let guided = guidedTools([]);
  try {
    const models = await listModelsForDetails();
    groups = toolGroups(models);
    guided = guidedTools(models);
  } catch (err) {
    console.error('[tools] catalog unavailable:', err && err.message);
  }

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <Main className="max-w-[1300px] mx-auto px-4 sm:px-6 pt-14 sm:pt-20 pb-28">
        <h1 className="vx-display vx-title-index max-w-[12ch]">{t('tools.title')}</h1>
        <p className="mt-6 mb-12 text-lg sm:text-xl text-vx-fg-body max-w-[46ch] leading-[1.5] text-pretty">
          {t('tools.lead')}
        </p>
        {guided.length > 0 && (
          <section aria-labelledby="guided-tools-heading" className="mb-14">
            <p className="text-sm font-semibold text-vx-accent">{t('tools.guided.kicker')}</p>
            <h2 id="guided-tools-heading" className="mt-1 text-2xl font-black tracking-[-0.03em]">{t('tools.guided.title')}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-vx-fg-muted">{t('tools.guided.lead')}</p>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {guided.map((tool) => (
                <li key={tool.id} className="flex min-h-52 flex-col rounded-2xl border border-vx-border bg-vx-panel-raised p-5 shadow-[0_1px_0_rgb(var(--vx-border)),0_14px_34px_rgb(0_0_0/0.08)]">
                  <div className="flex items-start justify-between gap-3">
                    <span className="vx-tool-surface grid size-12 place-items-center rounded-2xl border border-vx-border"><ToolIcon name={tool.id} size={28} /></span>
                    <span className="rounded-full bg-vx-panel px-2.5 py-1 font-vx-mono text-[9px] font-bold text-vx-fg-muted">{Number.isFinite(tool.credits) ? t('tools.guided.basePrice', { price: tool.credits }) : t(tool.priceKey)}</span>
                  </div>
                  <h3 className="mt-4 text-base font-extrabold text-vx-fg">{t(tool.titleKey)}</h3>
                  <p className="mt-1 text-xs leading-5 text-vx-fg-muted">{t(tool.blurbKey)}</p>
                  <p className="mt-3 text-[11px] leading-5 text-vx-fg-muted">{t('tools.guided.needs', { what: t(tool.needsKey) })}</p>
                  <Link href={localizedHref(locale, tool.href)} className="vx-press mt-auto inline-flex min-h-11 items-center justify-between rounded-full bg-vx-accent px-4 text-xs font-extrabold text-vx-accent-ink">
                    <span>{t('tools.guided.open')}</span><Icon name="arrowRight" size={15} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups.length === 0 && (
          <p className="text-vx-fg-body">{rich(t('tools.empty'), { studio: <Link href="/app/create" className="font-bold underline underline-offset-4">{t('tools.studio')}</Link> })}</p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-12 gap-y-12">
          {groups.map((g) => (
            <div key={g.key}>
              <div className="border-b-2 border-vx-fg pb-2">
                <div className="flex items-center gap-3">
                  <span className="vx-tool-surface grid size-11 shrink-0 place-items-center rounded-xl"><ToolIcon name={g.key} size={28} /></span>
                  <h2 className="text-xl font-black">{say(`tools.t.${g.key}.label`, g.label)}</h2>
                </div>
                <p className="mt-1 text-[14px] text-vx-fg-muted">{say(`tools.t.${g.key}.blurb`, g.blurb)}</p>
              </div>
              <ul className="mt-2">
                {g.tools.map((m) => (
                  <li key={m.id} className="py-3 border-b border-vx-border">
                    <div className="flex items-baseline gap-2 font-vx-mono text-[14px] vx-num">
                      <Link href={localizedHref(locale, `/models/${encodeURIComponent(m.id)}`)} className="min-w-0 truncate text-vx-fg-body hover:text-vx-fg hover:underline underline-offset-4">{m.title}</Link>
                      <span aria-hidden className="vx-leader flex-1" />
                      <span className="shrink-0 font-bold text-vx-money">{m.credits} cr</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3 text-[13px] text-vx-fg-muted">
                      <span>{t('tools.needs', { what: toolNeeds(m, t) })}</span>
                      <Link href={`/app/create?model=${encodeURIComponent(m.id)}`} className="shrink-0 inline-flex items-center pointer-coarse:min-h-11 font-bold text-vx-fg-body underline underline-offset-4 hover:text-vx-fg">{t('tools.use')}</Link>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Main>
      <FooterForest locale={locale} t={t} flush />
    </div>
  );
}
