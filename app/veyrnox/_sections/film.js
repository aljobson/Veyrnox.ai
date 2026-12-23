import { ScreeningStage } from '../_components/ScreeningStage';
import { getT } from '../../../lib/i18n/server';
import { localizedHref } from '../../../lib/i18n/locales.mjs';

/* ─── The film: the hero's promise, played out in fifteen seconds ─── */

// The film has no sound and no figures a reader needs: home.film.summary says
// what it shows, for anyone who cannot watch it. No prices there, so a catalog
// change never makes it wrong.
export async function LandingFilm() {
  return <ScreeningRoom />;
}

export async function ScreeningRoom() {
  const { locale, t } = await getT();
  return (
    <section id="breakthrough" data-vey-perch aria-labelledby="screening-title" className="scroll-mt-20 px-4 sm:px-6 max-w-[1300px] mx-auto pb-14 lg:pb-20">
      <ScreeningStage copy={{
        breakthroughTitle: t('home.breakthrough.title'),
        breakthroughSummary: t('home.breakthrough.film'),
        breakthroughPoints: [1, 2, 3, 4].map((n) => t(`home.breakthrough.point${n}`)),
        breakthroughClose: t('home.breakthrough.close'),
        productTitle: t('home.film.title'),
        productSummary: t('home.film.summary'),
        exploreModels: t('home.models.every'),
        modelsHref: localizedHref(locale, '/models'),
      }} />
    </section>
  );
}
