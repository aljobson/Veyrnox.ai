import LegalLink from '../../../components/LegalLink';
import Link from 'next/link';
import { ENTITY } from '../../legal/_lib/entity';
import { OPEN_GRAPH_BASE } from '../../seo';
import { Main } from '../_components/Main';
import { FooterForest } from '../_sections/footer';
import { MarketingNav } from '../_components/NavBar';
import { getT } from '../../../lib/i18n/server';
import { pageAlternates, openGraphLocale } from '../../../lib/i18n/metadata.mjs';
import { localizedHref } from '../../../lib/i18n/locales.mjs';

const LINK = 'inline-flex min-h-11 items-center font-bold underline underline-offset-4 hover:text-vx-accent';

export async function generateMetadata() {
  const { locale, t } = await getT();
  const alternates = pageAlternates(locale, '/support');
  const title = t('support.title');
  const description = t('support.meta.description');
  return {
    title,
    description,
    alternates,
    openGraph: { ...OPEN_GRAPH_BASE, title, description, url: alternates.canonical, ...openGraphLocale(locale) },
  };
}

export default async function SupportPage() {
  const { locale, t } = await getT();
  const questions = [
    { id: 'credits', link: <LegalLink element="Link" className={LINK} href="/legal/refund">{t.label('Refund Policy')}</LegalLink> },
    { id: 'plan', link: <Link className={LINK} href="/app/credits">{t.label('Credits & billing')}</Link> },
    { id: 'account', link: <Link className={LINK} href="/app/account">{t('support.account.link')}</Link> },
    { id: 'report', link: <Link className={LINK} href="/app/account/report">{t('support.report.link')}</Link> },
    { id: 'how', link: <Link className={LINK} href={localizedHref(locale, '/guides')}>{t.label('Guides')}</Link> },
  ];
  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <Main className="max-w-[1300px] mx-auto px-4 sm:px-6 pt-14 sm:pt-20 pb-28">
        <article className="max-w-[760px]">
          <h1 className="vx-display vx-title-index">{t('support.title')}</h1>
          <p className="mt-7 text-lg sm:text-xl text-vx-fg-body leading-[1.6]">{t('support.lead')}</p>
          <p className="mt-4">
            <a className={`${LINK} break-all text-xl sm:text-2xl`} href={`mailto:${ENTITY.supportEmail}`} dir="ltr">{ENTITY.supportEmail}</a>
          </p>

          <section className="mt-14 border-t-2 border-vx-fg pt-6" aria-labelledby="support-include">
            <h2 id="support-include" className="text-2xl font-black">{t('support.include.title')}</h2>
            <ul className="mt-4 list-disc space-y-2 ps-5 text-vx-fg-body leading-[1.65]">
              <li>{t('support.include.email')}</li>
              <li>{t('support.include.problem')}</li>
              <li>{t('support.include.payment')}</li>
            </ul>
            <p className="mt-4 font-bold">{t('support.include.never')}</p>
          </section>

          <section className="mt-14" aria-labelledby="support-questions">
            <h2 id="support-questions" className="text-2xl font-black">{t('support.questions')}</h2>
            <div className="mt-6 border-t border-vx-border">
              {questions.map(({ id, link }) => (
                <div key={id} className="border-b border-vx-border pt-5 pb-3">
                  <h3 className="text-lg font-bold">{t(`support.${id}.q`)}</h3>
                  <p className="mt-2 text-vx-fg-body leading-[1.65]">{t(`support.${id}.a`)}</p>
                  {link}
                </div>
              ))}
            </div>
          </section>
        </article>
      </Main>
      <FooterForest locale={locale} t={t} flush />
    </div>
  );
}
