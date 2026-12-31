import Link from 'next/link';
import { getT } from '../../../lib/i18n/server';
import { rich } from '../../../lib/i18n/rich';
import { OPEN_GRAPH_BASE } from '../../seo';
import { Icon } from '../_components/Icon';
import { Main } from '../_components/Main';
import { MarketingNav } from '../_components/NavBar';
import { FooterForest } from '../_sections/footer';
import { Benchmark } from './Benchmark';

export async function generateMetadata() {
  const { t } = await getT();
  const title = t('benchmark.meta.title');
  const description = t('benchmark.meta.description');
  return {
    title,
    description,
    alternates: { canonical: '/benchmark' },
    openGraph: { ...OPEN_GRAPH_BASE, title, description, url: '/benchmark' },
  };
}

export default async function BenchmarkPage() {
  const { locale, t } = await getT();
  return (
    <>
      <MarketingNav />
      <Main className="mx-auto max-w-[1300px] px-4 sm:px-6 pt-12 sm:pt-20 pb-24">
        <Benchmark>
          <div>
            <p className="flex items-center gap-2 font-vx-mono text-xs font-bold uppercase tracking-[0.12em] text-vx-accent">
              <Icon name="equalizer" size={20} /> {t('benchmark.kicker')}
            </p>
            <h1 className="vx-display vx-title-detail mt-6">
              {rich(t('benchmark.title'), { brand: <span className="text-vx-accent">Veyrnox.ai</span> })}
            </h1>
            <p className="mt-5 max-w-[45ch] text-lg leading-relaxed text-vx-fg-body">
              {t('benchmark.intro')}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] font-bold">
              <Link href="/pricing" className="vx-press inline-flex items-center gap-2 rounded-full bg-vx-accent px-6 py-3.5 text-vx-accent-ink hover:bg-vx-accent-hover">
                {t('benchmark.cta')} <Icon name="arrowRight" />
              </Link>
              <a href="#features" className="inline-flex items-center gap-2 py-3 hover:text-vx-accent">
                {t('benchmark.jump')} <Icon name="arrowDown" />
              </a>
            </div>
          </div>
        </Benchmark>
      </Main>
      <FooterForest locale={locale} t={t} flush />
    </>
  );
}
