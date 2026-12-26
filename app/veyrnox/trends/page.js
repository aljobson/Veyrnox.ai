import { Main } from '../_components/Main';
import { MarketingNav } from '../_components/NavBar';
import { Trends } from '../_components/Trends';
import { pageAlternates } from '../../../lib/i18n/metadata.mjs';
import { getT } from '../../../lib/i18n/server';

export async function generateMetadata() {
  const { locale, t } = await getT();
  return { title: t('trends.title'), description: t('trends.lead'), alternates: pageAlternates(locale, '/trends') };
}

export default async function TrendsPage({ searchParams }) {
  const params = await searchParams;
  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <Main><Trends initialTrend={params?.trend} /></Main>
    </div>
  );
}
