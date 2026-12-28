import Link from 'next/link';
import { MediaTile } from '../_components/MediaTile';
import { SHOWCASE_CLIPS } from '../_lib/showcase';
import { FEATURE_CARDS, shelfName } from '../_lib/tokens';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { GALLERY_PRESETS } from '../_lib/templates';
import { PreviewToggle } from '../_components/PreviewToggle';
import { PriceSlip } from '../_components/PriceSlip';
import { getT } from '../../../lib/i18n/server';
import { localizedHref } from '../../../lib/i18n/locales.mjs';

/* ─── Hero: say what to make; the clips below it are the first pictures ─── */

export async function Hero({ models, packPrice }) {
  const { locale, t } = await getT();
  return (
    <section className="vx-hero-stage relative overflow-hidden">
      <div className="px-4 sm:px-6 max-w-[1300px] mx-auto pt-5 sm:pt-8 pb-4 sm:pb-6 text-center">
        <h1 className="vx-display vx-title-index">
          {t('home.hero.title')}
        </h1>
        <p className="mx-auto mt-2 max-w-[72ch] text-base sm:mt-3 sm:text-lg leading-normal text-vx-fg-body text-pretty">
          {t('home.hero.lead')}
        </p>
        {/* Packs only: plan credits do expire. No readable price, no price quoted. */}
        <p className="mx-auto mt-1 max-w-[72ch] text-balance">
          <Link href={localizedHref(locale, '/pricing#credit-packs')} className="inline-flex min-h-11 items-center text-base font-bold leading-snug text-vx-fg underline decoration-vx-accent decoration-2 underline-offset-[6px] hover:decoration-vx-fg sm:text-lg">
            {packPrice ? t('home.hero.packs', { price: packPrice }) : t('pricing.packs.lead')}
          </Link>
        </p>
        <div className="vx-prompt-ring mx-auto mt-4 max-w-3xl sm:mt-3">
          <PriceSlip models={models} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 sm:mt-4 sm:gap-2">
          <WorkspaceLink href={localizedHref(locale, '/app/music/create')}>{t('audioTemplates.cat.MUSIC')}</WorkspaceLink>
          <WorkspaceLink href={localizedHref(locale, '/app/text-to-speech')}>{t('label.Text to Speech')}</WorkspaceLink>
          <WorkspaceLink href={localizedHref(locale, '/pricing')}>{t('home.hero.prices')}</WorkspaceLink>
        </div>
      </div>
    </section>
  );
}

/* ─── What it makes: five tiles, each opens a model or the presets ─── */

const modelOf = (href) => new URL(href, 'https://x').searchParams.get('model');

// Four of the five clips are portrait (9:16 and 406:720) and one is 4:3. Each
// at its own shape left the row ragged, with the 4:3 card a third of the height
// of its neighbours and the five price lines on five different baselines. One
// portrait frame (MediaTile `ambient`) keeps every clip whole, lines the
// prices up, and lets the landscape clip sit in it on a blurred copy of itself.
const PORTRAIT_FRAME = '9 / 16';

export async function FeaturedHeroCards({ catalog }) {
  const { locale, t } = await getT();
  const rowOf = (id) => catalog.find((m) => m.id === internalModelId(id));
  return (
    <section id="explore" data-vey-perch className="px-4 sm:px-6 max-w-[1300px] mx-auto pt-2 pb-14 lg:pb-20">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 sm:mb-6">
        <h2 id="featured-title" className="sr-only">{t('home.cards.heading')}</h2>
        <p aria-hidden="true" className="vx-display text-[24px] sm:text-[40px]">{t('home.cards.heading')}</p>
        <div className="flex flex-wrap items-center gap-4">
          <PreviewToggle label={t('home.cards.pause')} />
          <Link href={localizedHref(locale, '/presets')} className="text-[14px] font-bold text-vx-fg-body underline decoration-vx-border decoration-2 underline-offset-[6px] hover:text-vx-fg hover:decoration-vx-accent">
            {t('home.templates.all')}
          </Link>
        </div>
      </div>
      <p id="featured-scroll-hint" className="sr-only">{t('home.cards.hint')}</p>
      {/* Below sm the five tiles are one swipe row, not a stack. It runs to
          the screen edge so the next tile shows there is more; the vertical
          padding keeps the rise and the focus ring inside the scroller,
          which clips both axes. Every tile shares one frame, so the
          captions and prices sit on one line across the row. */}
      <div role="region" aria-labelledby="featured-title" aria-describedby="featured-scroll-hint" className="-mx-4 -my-2 flex snap-x snap-mandatory items-start gap-x-3 gap-y-6 overflow-x-auto scroll-ps-4 px-4 py-2 sm:mx-0 sm:my-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:py-0 lg:grid-cols-5">
        {FEATURE_CARDS.map((f, i) => {
          const row = rowOf(f.modelId || modelOf(f.href));
          const clip = SHOWCASE_CLIPS[f.key];
          const title = t(f.key === 'presets' ? 'home.cards.presets-title' : `home.cards.${f.key}`);
          return (
            <MediaTile
              key={f.key}
              href={f.href}
              clip={clip && { ...clip, objectFit: 'contain' }}
              imageSizes="(max-width: 639px) 72vw, (max-width: 1023px) 50vw, 20vw"
              ariaLabel={t('home.cards.open', { title })}
              className="vx-rise block w-[72%] shrink-0 snap-start text-start sm:w-auto"
              style={{ '--vx-i': i }}
              mediaClassName="rounded-2xl"
              ambient
              autoplay
              mediaStyle={{ background: f.bg, aspectRatio: PORTRAIT_FRAME }}
              footer={
                <div className="pt-3 flex flex-col gap-2">
                  <div className="font-black text-[17px] leading-[1.15] text-balance">{title}</div>
                  <div className="flex items-baseline gap-2 font-vx-mono text-[12px] text-vx-fg-body vx-num">
                    <span className="truncate">{row ? shelfName(row.name) : t('home.cards.presets')}</span>
                    <span aria-hidden className="vx-leader flex-1" />
                    <span className={`shrink-0 font-bold ${row ? 'text-vx-money' : ''}`}>{row ? `${row.credits} cr` : t('home.cards.looks', { n: GALLERY_PRESETS.length })}</span>
                  </div>
                </div>
              }
            />
          );
        })}
      </div>
    </section>
  );
}

function WorkspaceLink({ href, children }) {
  return (
    <Link href={href} className="vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-3 text-xs font-semibold sm:px-4 sm:text-sm text-vx-fg-body hover:border-vx-fg-muted hover:text-vx-fg">
      {children}
    </Link>
  );
}
