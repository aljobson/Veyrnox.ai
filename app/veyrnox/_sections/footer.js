import { faqCopyKey, faqQuestionCopyKey, priceCopyKey } from '../../../lib/i18n/serverPriceWording.js';
import LegalLink from '../../../components/LegalLink';
import Link from 'next/link';
import { Logo } from '../_components/Logo';
import { PrintOnView } from '../_components/PrintOnView';
import { ENTITY } from '../../legal/_lib/entity';
import { rich } from '../../../lib/i18n/rich';
import { LEGAL_UPDATED } from '../../../lib/legalUpdated.mjs';
import { localizedHref, localeInfo } from '../../../lib/i18n/locales.mjs';
import {
  FAQ,
  MORE_FEATURES,
  footerStamp,
  SUPPORT_EMAIL,
  distinctShelfNames,
} from '../_lib/tokens';

/* ─── Every credit leaves a line: an example statement ─── */

// Built from live catalog rows, so the example never quotes a price the
// shelf above contradicts. Labelled as an example on the slip itself.
const EXAMPLE_PACK_CREDITS = 1050;

function exampleLines(catalog, t) {
  const images = catalog
    .filter((m) => m.kind === 'image' && !m.gated)
    .sort((a, b) => a.credits - b.credits);
  const audio = catalog.find((m) => m.kind === 'audio' && !m.gated);
  const nameOf = distinctShelfNames(catalog);
  const lines = [{ label: t('home.ledger.purchase'), delta: EXAMPLE_PACK_CREDITS }];
  let balance = EXAMPLE_PACK_CREDITS;
  // A line the running balance cannot cover is left out: the example never
  // prints a charge the account could not have paid.
  const charge = (row, extra = []) => {
    if (!row || row.credits > balance) return;
    lines.push({ label: nameOf(row), delta: -row.credits }, ...extra);
    balance += -row.credits + extra.reduce((n, l) => n + l.delta, 0);
  };
  charge(images[0]);
  if (images[1]) {
    charge(images[1], [{ label: t('home.ledger.refund'), delta: images[1].credits, refund: true }]);
  }
  charge(audio);
  return lines;
}

const fmt = (n) => (n > 0 ? `+${n}` : `\u2212${Math.abs(n)}`);

export function LedgerExample({ catalog, locale = 'en', t }) {
  const lines = exampleLines(catalog, t);
  const balance = lines.reduce((n, l) => n + l.delta, 0);
  return (
    <section data-vey-perch className="px-4 sm:px-6 pt-32 sm:pt-44 max-w-[1300px] mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-[0.8fr_1fr] gap-12 lg:gap-20 items-center">
        <div className="vx-printer-dock order-2 lg:order-1 max-w-[460px] w-full mx-auto rounded-[2rem] p-4 lg:mx-0">
          <div className="vx-paper-shadow">
            <div className="vx-paper px-6 sm:px-8 pt-9 pb-10">
              {/* Append-only, so the example is drawn that way: each line is
                  added under the last as the slip comes into view, the
                  balance last (PrintOnView, .vx-feed in veyrnox.css). */}
              <PrintOnView>
                <div className="flex items-baseline justify-between text-[13px] font-bold">
                  <span>{t('home.ledger.statement')}</span>
                  <span className="font-normal text-vx-fg-muted">{t('home.ledger.example')}</span>
                </div>
                <div className="vx-perf mt-4" aria-hidden />
                <dl className="mt-4 space-y-2 font-vx-mono text-[13.5px] vx-num">
                  {lines.map((l, i) => (
                    <div key={i} className="vx-feed-line flex items-baseline gap-2" style={{ '--vx-i': i }}>
                      <dt className={`min-w-0 ${l.refund ? 'text-vx-accent font-bold' : 'truncate'}`}>{l.label}</dt>
                      <span aria-hidden className="vx-leader flex-1" />
                      <dd className={`shrink-0 font-bold ${l.delta > 0 ? 'text-vx-accent' : 'text-vx-money'}`}>{fmt(l.delta)}</dd>
                    </div>
                  ))}
                </dl>
                <div className="vx-feed-line vx-perf mt-5" aria-hidden style={{ '--vx-i': lines.length }} />
                <div className="vx-feed-line mt-4 flex items-baseline justify-between font-vx-mono text-[15px] font-bold vx-num" style={{ '--vx-i': lines.length + 1 }}>
                  <span>{t('home.ledger.balance')}</span>
                  <span className="text-vx-money">{balance} cr</span>
                </div>
              </PrintOnView>
            </div>
          </div>
        </div>
        <div className="order-1 lg:order-2">
          <h2 className="vx-display text-[40px] sm:text-[56px] max-w-[12ch]">{t('home.ledger.title')}</h2>
          <ul className="mt-10 space-y-7 max-w-[46ch]">
            <li>
              <p className="text-lg font-bold">{t('home.ledger.a.head')}</p>
              <p className="mt-1 text-vx-fg-body leading-[1.6]">{t(priceCopyKey('home.ledger.a.body'))}</p>
            </li>
            <li>
              <p className="text-lg font-bold">{t('home.ledger.b.head')}</p>
              <p className="mt-1 text-vx-fg-body leading-[1.6]">{t('home.ledger.b.body')}</p>
            </li>
            <li>
              <p className="text-lg font-bold">{t('home.ledger.c.head')}</p>
              <p className="mt-1 text-vx-fg-body leading-[1.6]">{t('home.ledger.c.body')}</p>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ─── FAQ ─── */

export function FAQBlock({ locale = 'en', t }) {
  return (
    <section data-vey-perch id="faq" className="px-4 sm:px-6 pt-24 sm:pt-28 max-w-[1300px] mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-[0.8fr_1fr] gap-8 lg:gap-20">
        <h2 className="vx-display text-[40px] sm:text-[56px] lg:sticky lg:top-24 self-start">{t('home.faq.title')}</h2>
        <div className="border-t-2 border-vx-fg">
          {FAQ.map((row, i) => (
            <details key={row.q} className="vx-details group border-b border-vx-border">
              <summary className="cursor-pointer list-none flex items-center justify-between gap-6 py-5">
                <span className="text-[17px] font-bold">{t(faqQuestionCopyKey(i))}</span>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-2xl leading-none text-vx-fg-muted transition-transform duration-200 group-open:rotate-45 group-open:text-vx-accent group-hover:text-vx-fg"
                >
                  +
                </span>
              </summary>
              <p className="pb-6 -mt-1 text-[15px] text-vx-fg-body leading-[1.65] max-w-[62ch]">
                {t(faqCopyKey(i))}
                {row.link && (
                  <>
                    {' '}
                    <Link href={localizedHref(locale, row.link.href)} className="font-bold text-vx-fg underline underline-offset-4 hover:text-vx-accent">
                      {t(`home.faq.${i}.link`)}
                    </Link>
                  </>
                )}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ─── Closing CTA ─── */

export function ClosingCTA({ locale = 'en', t }) {
  return (
    <section data-vey-perch className="px-4 sm:px-6 pt-28 sm:pt-36 max-w-[1300px] mx-auto">
      {/* A panel, not loose type: the last screen of the page reads as the
          place to act. Beside the headline, the slip a new account starts
          with: the page ends on the receipt it opened with. */}
      <div className="vx-surface rounded-2xl px-6 py-14 sm:px-12 sm:py-20 lg:px-16 lg:py-24 lg:grid lg:grid-cols-[1fr_auto] lg:items-center lg:gap-16">
        <div>
          <h2 className="vx-display vx-title-index max-w-[11ch]">
            {t('home.cta.title')}
          </h2>
          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
            <Link href={localizedHref(locale, '/app/create?model=nano-banana-a1')} className="vx-press inline-flex min-h-11 items-center rounded-full bg-vx-accent text-vx-accent-ink px-8 py-4 text-base font-extrabold hover:bg-vx-accent-hover">
              {t('home.cta.open')}
            </Link>
            <Link href={localizedHref(locale, '/pricing')} className="text-[15px] font-bold text-vx-fg-body underline decoration-vx-border decoration-2 underline-offset-[6px] hover:text-vx-fg hover:decoration-vx-accent">
              {t('home.hero.prices')}
            </Link>
          </div>
          <p className="mt-6 text-vx-fg-muted text-[15px]">{t('home.cta.paidNote')}</p>
        </div>
        {/* Decorative: the note above says the same thing in words. */}
        <div aria-hidden="true" className="vx-printer-dock hidden lg:block w-80 rotate-2 rounded-[2rem] p-4">
          <div className="vx-paper-shadow">
          <div className="vx-paper px-6 pt-8 pb-9">
            <PrintOnView>
              <div className="vx-feed-line flex items-baseline gap-2 font-vx-mono text-[13.5px] vx-num" style={{ '--vx-i': 0 }}>
                <span className="min-w-0 truncate">{t('home.ledger.purchase')}</span>
                <span className="vx-leader flex-1" />
                <span className="shrink-0 font-bold text-vx-accent">{fmt(EXAMPLE_PACK_CREDITS)}</span>
              </div>
              <div className="vx-feed-line vx-perf mt-4" style={{ '--vx-i': 1 }} />
              <div className="vx-feed-line mt-4 flex items-baseline justify-between font-vx-mono text-[15px] font-bold vx-num" style={{ '--vx-i': 2 }}>
                <span>{t('home.ledger.balance')}</span>
                <span className="text-vx-money">{EXAMPLE_PACK_CREDITS} cr</span>
              </div>
            </PrintOnView>
          </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ─── Footer forest ─── */

// `flush`: for a page whose <Main> already ends with its own bottom padding
// (every public page but the home page), so the gap is not doubled.
export function FooterForest({ locale = 'en', t, flush = false }) {
  const info = localeInfo(locale);
  return (
    <footer className={`${flush ? '' : 'mt-28 sm:mt-36 '}border-t border-vx-border`}>
      <div className="max-w-[1300px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[1.4fr_repeat(4,1fr)] gap-8 sm:gap-10">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1">
            {/* The wordmark is the conventional way back to the top of a
                site; it used to be inert down here. */}
            <Link href={localizedHref(locale, '/')} aria-label={t('ui.home')} className="inline-flex">
              <Logo size={28} wordmark />
            </Link>
            <p className="mt-4 text-sm text-vx-fg-body max-w-[320px] leading-[1.6]">{t(priceCopyKey('footer.tagline'))}</p>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="mt-4 inline-block text-[13px] text-vx-accent underline underline-offset-4 hover:text-vx-accent-hover"
            >
              {SUPPORT_EMAIL}
            </a>
          </div>
          {MORE_FEATURES.map((col) => (
            <div key={col.group}>
              <h3 className="text-[13px] font-bold text-vx-fg mb-1.5">{t.label(col.group)}</h3>
              <ul>
                {col.items.map((it) => (
                  <li key={it.label}>
                    <FooterLink href={localizedHref(locale, it.href)}>{t.label(it.label)}</FooterLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-vx-border">
        <div className="max-w-[1300px] mx-auto px-4 sm:px-6 py-4 text-xs text-vx-fg-muted flex flex-col md:flex-row items-start md:items-center justify-between gap-1 md:gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* Called at render, not at module load: a constant froze the
                year to whenever the Worker bundle happened to boot. */}
            <span>{footerStamp()}</span>
            <span aria-hidden="true">·</span>
            <span>{t('footer.company', { no: ENTITY.companyNo, jurisdiction: ENTITY.jurisdiction })}</span>
            <span aria-hidden="true">·</span>
            <span>
              {rich(t('footer.updated'), { date: <time dateTime={LEGAL_UPDATED}>{formatUpdated(LEGAL_UPDATED, info.hreflang)}</time> })}
            </span>
          </div>
          {/* py-2 on each link, taken back out of the bar's own padding: the
              row reads the same and a mouse gets 32px instead of 16. A thumb
              gets 44. */}
          <div className="flex flex-wrap gap-x-4">
            <LegalLink element="Link" href="/legal/terms" className="py-2 pointer-coarse:py-3.5 transition-colors hover:text-vx-fg">{t.label('Terms')}</LegalLink>
            <LegalLink element="Link" href="/legal/privacy" className="py-2 pointer-coarse:py-3.5 transition-colors hover:text-vx-fg">{t.label('Privacy')}</LegalLink>
            <LegalLink element="Link" href="/legal/aup" className="py-2 pointer-coarse:py-3.5 transition-colors hover:text-vx-fg">{t.label('Acceptable Use')}</LegalLink>
            <LegalLink element="Link" href="/legal/cinema-content" className="py-2 pointer-coarse:py-3.5 transition-colors hover:text-vx-fg">{t.label('Cinema Content')}</LegalLink>
            <Link href="/design-system" className="py-2 pointer-coarse:py-3.5 transition-colors hover:text-vx-fg">{t.label('Design')}</Link>
            {/* Replaces the floating back-to-top button, which sat over page
                content. #main is focusable, so focus moves with the scroll. */}
            <a href="#main" data-back-to-top className="py-2 pointer-coarse:py-3.5 transition-colors hover:text-vx-fg">{t('chrome.backToTop')}</a>
          </div>
        </div>
      </div>
    </footer>
  );
}

// mailto: and other external schemes go through a plain anchor — next/link
// is for routes it can prefetch.

// The row's height is the link's own padding, not a gap between rows, so the
// whole pitch is tappable (32px, 44px on touch); as bare inline text each
// link was 14px tall.
export function FooterLink({ href, children }) {
  const cls = 'inline-block py-1.5 pointer-coarse:py-3 text-[13px] leading-5 text-vx-fg-body transition-colors hover:text-vx-fg underline-offset-4 hover:underline';
  if (!href) return <span className="inline-block py-1.5 text-[13px] leading-5 text-vx-fg-muted">{children}</span>;
  if (/^[a-z]+:/i.test(href)) {
    return <a href={href} className={cls}>{children}</a>;
  }
  return <Link href={href} className={cls}>{children}</Link>;
}

export function formatUpdated(iso, tag = 'en-GB') {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(tag === 'en' ? 'en-GB' : tag, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
