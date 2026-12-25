import { notFound } from 'next/navigation';
import { OPEN_GRAPH_BASE } from '../../../seo';
import { REMAKE_CHALLENGE_PATH, remakeChallenge, remakeChallengePhase } from '../../../../lib/remakeChallenge.js';
import { remakeChallengeText } from '../../../../lib/remakeChallengeText.js';
import { getT } from '../../../../lib/i18n/server';
import { FooterForest } from '../../_sections/footer';
import { Main } from '../../_components/Main';
import { MarketingNav } from '../../_components/NavBar';
import { SwapRow } from '../../_components/SwapRow';
import { ChallengeHero } from './ChallengeHero';
import { ChallengeSteps } from './ChallengeSteps';
import { ChallengeRules } from './ChallengeRules';

// The setting and the clock are read on every request, so the page opens and closes on its own days.
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { t } = await getT();
  if (!remakeChallenge()) return { title: t('notfound.meta.title'), robots: { index: false } };
  const say = remakeChallengeText(t);
  const description = say('meta.description');
  return {
    title: say('meta.title'),
    description,
    alternates: { canonical: REMAKE_CHALLENGE_PATH },
    openGraph: { ...OPEN_GRAPH_BASE, title: say('meta.ogTitle'), description, url: REMAKE_CHALLENGE_PATH },
  };
}

export default async function RemakeChallengePage() {
  const challenge = remakeChallenge();
  if (!challenge) notFound();
  const { locale, t } = await getT();
  const say = remakeChallengeText(t);
  const phase = remakeChallengePhase(challenge);
  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <Main className="max-w-[1300px] mx-auto px-4 sm:px-6 pt-14 sm:pt-20 pb-28">
        <ChallengeHero challenge={challenge} phase={phase} say={say} t={t} />
        {phase === 'over' ? null : <ChallengeSteps challenge={challenge} phase={phase} say={say} t={t} />}
        {phase === 'open' || phase === 'upcoming' ? (
          <div id="scenes" className="mt-24 scroll-mt-24 sm:mt-32"><SwapRow /></div>
        ) : null}
        <ChallengeRules challenge={challenge} say={say} t={t} />
      </Main>
      <FooterForest locale={locale} t={t} flush />
    </div>
  );
}
