import { notFound } from 'next/navigation';
import { OPEN_GRAPH_BASE } from '../../seo';
import { REFERRAL_PROGRAM_PATH, REFERRAL_PROGRAM_TERMS, referralProgramOpen } from '../../../lib/referralProgram.js';
import { referralProgramText } from '../../../lib/referralProgramText.js';
import { getT } from '../../../lib/i18n/server';
import { FooterForest } from '../_sections/footer';
import { Main } from '../_components/Main';
import { MarketingNav } from '../_components/NavBar';
import { ReferralExamples } from './ReferralExamples';
import { ReferralHero } from './ReferralHero';
import { ReferralSteps } from './ReferralSteps';
import { ReferralTerms } from './ReferralTerms';

// The switch is read on every request.
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { t } = await getT();
  if (!referralProgramOpen()) return { title: t('notfound.meta.title'), robots: { index: false } };
  const say = referralProgramText(t);
  const { steps, months } = REFERRAL_PROGRAM_TERMS;
  const description = say('meta.description', { from: steps[0].percent, to: steps.at(-1).percent, months });
  return {
    title: say('meta.title'),
    description,
    alternates: { canonical: REFERRAL_PROGRAM_PATH },
    openGraph: { ...OPEN_GRAPH_BASE, title: say('meta.ogTitle'), description, url: REFERRAL_PROGRAM_PATH },
  };
}

export default async function ReferralProgramPage() {
  if (!referralProgramOpen()) notFound();
  const { locale, t } = await getT();
  const say = referralProgramText(t);
  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <Main className="max-w-[1300px] mx-auto px-4 sm:px-6 pt-14 sm:pt-20 pb-28">
        <ReferralHero say={say} t={t} />
        <ReferralExamples say={say} />
        <ReferralSteps say={say} t={t} />
        <ReferralTerms say={say} t={t} />
      </Main>
      <FooterForest locale={locale} t={t} flush />
    </div>
  );
}
