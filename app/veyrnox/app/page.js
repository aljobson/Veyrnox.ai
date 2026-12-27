'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import Link from 'next/link';
import Image from 'next/image';
import { AppNav } from '../_components/NavBar';
import { Main } from '../_components/Main';
import { SwapRow } from '../_components/SwapRow';
import { HomeTemplateCatalog } from '../_components/HomeTemplateCatalog';
import { VibeOffer } from '../_components/VibeOffer';
import { YourWinsCard } from '../_components/YourWinsCard';
import { PriceSlip } from '../_components/PriceSlip';
import { useCatalog } from '../_lib/useCatalog';
import { useVibe } from '../_lib/creatorProfile';
import { recordHomeStart } from '../_lib/firstGoalSync';
import { FILM_STUDIO_ENABLED } from '../_lib/filmStudioSwitch';
import { FirstRunFlow } from '../_components/FirstRunFlow';
import { hasRealAnswer, orderStarts } from '../_lib/firstProfile';
import { useFirstProfile } from '../_lib/useFirstProfile';
import { Icon } from '../_components/Icon';
import { MotionDiscoveryRail } from '../_components/MotionDiscoveryRail';

import StudioFeatures from '../_components/StudioFeatures';
import StudioGallery from '../_components/StudioGallery';
import { StudioBanner, StudioComposer, StudioTitle, StudioModels } from '../_components/StudioStart';
import styles from '../_components/StudioFrame.module.css';

function StarterIcon({ name }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {name === 'create' && <><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.5" /><path d="m4 18 5-5 4 4 3-3 4 4" /></>}
      {name === 'audio' && <><path d="M9 18V6l11-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>}
      {name === 'chat' && <><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /><path d="M8 9h8M8 13h5" /></>}
      {name === 'film' && <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 4v16M16 4v16M4 9h4m8 0h4M4 15h4m8 0h4" /></>}
      {name === 'smart-cut' && <><path d="m4 4 7 7M4 20l7-7" /><circle cx="4" cy="4" r="2" /><circle cx="4" cy="20" r="2" /><path d="m13 12 7-4M13 12l7 4" /></>}
      {name === 'social' && <><path d="M4 18V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10" /><path d="m9 10 6 3-6 3zM3 18h18" /></>}
    </svg>
  );
}

// Each start wears its feature hue on the icon, the same hues the mobile Home
// uses (docs/design-goal-criteria.md). The hover edge and the arrow answer
// the pointer, so they stay aqua.
const STARTER_HUE = {
  create: 'bg-vx-accent/10 text-vx-accent',
  audio: 'bg-vx-hue-rose/10 text-vx-hue-rose',
  chat: 'bg-vx-hue-sky/10 text-vx-hue-sky',
  film: 'bg-vx-hue-iris/10 text-vx-hue-iris',
  'smart-cut': 'bg-vx-hue-rose/10 text-vx-hue-rose',
  social: 'bg-vx-hue-iris/10 text-vx-hue-iris',
};

function StarterCard({ href, label, description, icon, suggested }) {
  const hue = STARTER_HUE[icon] || STARTER_HUE.create;
  return (
    <Link
      href={href}
      onClick={() => { void recordHomeStart(icon); }}
      data-testid={`explore-starter-${icon}`}
      className="group flex min-h-14 shrink-0 items-center gap-2 rounded-2xl border border-vx-border bg-vx-panel py-2 ps-2 pe-4 sm:min-h-20 sm:shrink sm:gap-3 sm:p-4 transition-[border-color,background-color,scale] duration-150 ease-(--vx-ease-out) hover:border-vx-accent hover:bg-vx-base active:scale-[0.97]"
    >
      <span className={`inline-flex h-10 w-10 shrink-0 sm:h-11 sm:w-11 items-center justify-center rounded-xl ${hue}`}>
        <StarterIcon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        {suggested && <span data-testid="explore-starter-suggested" className="mb-1 block w-fit rounded-full bg-vx-fg/10 px-2 py-0.5 text-xs font-semibold text-vx-fg-body">{suggested}</span>}
        <span className="block whitespace-nowrap text-sm font-bold sm:whitespace-normal sm:text-base">{label}</span>
        <span className="sr-only text-pretty text-sm text-vx-fg-muted sm:not-sr-only sm:line-clamp-2">{description}</span>
      </span>
    </Link>
  );
}

export default function Explore() {
  return <Suspense fallback={<Home />}><StudioView /></Suspense>;
}

function StudioView() {
  const mode = useSearchParams().get('studio');
  return <Home mode={mode === 'video' || mode === 'image' ? mode : undefined} />;
}

function Home({ mode }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  // The vibe check (ADR-0251): an invitation while no choice is on record, and the order of templates once there is one.
  const vibe = useVibe();
  // The first-run answers (ADR-0339) order the start options; with none on record the order is the default one.
  const profile = useFirstProfile();
  const suggestedLabel = (index) => (index === 0 && profile.ready && hasRealAnswer(profile) ? t('app.create.firstRun.suggested') : null);
  return (
    <div className={styles.frame}>
      <StudioBanner mode={mode} />
      {/* No balance prop: AppNav reads the signed-in balance itself. This
          used to pass a hardcoded 823, so the pill showed a number that
          belonged to nobody. */}
      <AppNav active={mode || "explore"} />
      <FirstRunFlow />
      <Main className={styles.main}>
        <header className={styles.hero} data-mode={mode}>
          <h1 className="sr-only">{t('app.explore.start')}</h1>
          <StudioTitle mode={mode} />
          <div className="vx-prompt-ring mt-0">
            <PriceSlip key={mode || "explore"} mode={mode} composer={StudioComposer} models={models} priceReady={live} onStart={() => { void recordHomeStart('create'); }} />
          </div>
        </header>
        <StudioFeatures promoOnly={!!mode} />
        {mode === 'image' && live && <StudioModels models={models} kind={mode} />}
        {mode === 'video' && <div className="my-12"><StudioGallery shelvesOnly videoTrends /></div>}
        {mode === 'video' && live && <StudioModels models={models} kind={mode} />}
        {!mode && <>

        {/* `relative` keeps the cards' screen-reader text inside this scroller; without it the whole page scrolls sideways on a phone. */}
        <section aria-label={t('app.explore.start')} className="relative -mx-4 my-6 flex gap-2 overflow-x-auto [scrollbar-width:none] scroll-ps-4 px-4 py-1 sm:mx-0 sm:my-8 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:p-0 xl:grid-cols-4">
          {orderStarts(profile.ready ? profile.role : null, profile.ready ? profile.goal : null).filter((key) => FILM_STUDIO_ENABLED || key !== 'film').map((key, index) => (
            key === 'create' ? <StarterCard href="/app/create" key={key} label={t('label.Create')} description={t('app.explore.createStart')} icon="create" suggested={suggestedLabel(index)} />
              : key === 'social' ? <StarterCard href="/social-cinema" key={key} label={t('label.Social Cinema')} description={t('streaming.description')} icon="social" suggested={suggestedLabel(index)} />
              : key === 'chat' ? <StarterCard href="/app/chat" key={key} label={t('label.LLM Chat')} description={t('app.explore.chat')} icon="chat" suggested={suggestedLabel(index)} />
              : key === 'film' ? <StarterCard href="/app/film-studio" key={key} label={t('label.Film Studio')} description={t('app.explore.filmStart')} icon="film" suggested={suggestedLabel(index)} />
              : <StarterCard href="/app/library#smart-cut" key={key} label={t('app.explore.smartCut')} description={t('app.explore.smartCutStart')} icon="smart-cut" suggested={suggestedLabel(index)} />
          ))}
        </section>

        {/* Pictures first, then Oddlings and Wins, then the templates: the list is long, so nothing below it is found. */}
        <SwapRow />
        <Link href="/app/oddlings" className="group mb-12 mt-8 grid overflow-hidden rounded-2xl border border-vx-border bg-vx-panel transition-[border-color,scale] duration-150 ease-(--vx-ease-out) hover:border-vx-accent active:scale-[0.99] lg:grid-cols-[.9fr_1.1fr]">
          <div className="relative min-h-52 overflow-hidden bg-vx-base lg:min-h-64">
            <Image
              src="/oddlings/oddling-body-chaos.webp"
              width={1600}
              height={800}
              alt={t("app.explore.castAlt")}
              loading="lazy"
              sizes="(max-width: 1023px) 100vw, 55vw"
              className="absolute inset-0 h-full w-full object-cover outline -outline-offset-1 outline-white/10 transition-transform duration-300 ease-(--vx-ease-out) motion-safe:group-hover:scale-[1.02]"
            />
            <div className="absolute inset-0 bg-linear-to-t from-black/65 via-transparent to-transparent" />
            <span className="absolute bottom-4 start-4 rounded-full border border-white/20 bg-black/45 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">{t("app.explore.cast")}</span>
          </div>
          <span className="flex flex-col justify-center p-6 sm:p-8 lg:p-10">
            <span className="text-xs font-semibold text-vx-accent">{t("app.explore.new")}</span>
            <span className="vx-display mt-3 text-[34px] sm:text-[42px]">{t("app.explore.silhouette")}</span>
            <span className="mt-4 max-w-[38ch] leading-relaxed text-vx-fg-body">{t("app.explore.oddlings")}</span>
            <span className="mt-5 font-bold text-vx-accent">{t("app.explore.openOddlings")}</span>
          </span>
        </Link>
        <YourWinsCard />
        </>}
        {mode !== 'video' && <div className="my-12"><StudioGallery home videoTrends={!mode} /></div>}
        {live && <MotionDiscoveryRail models={models} live={live} />}
        <section aria-labelledby="explore-presets-title" className="mb-12">
          <h2 id="explore-presets-title" className="vx-display text-balance text-[30px] sm:text-[38px]">{t.label('Templates')}</h2>
          <HomeTemplateCatalog />
        </section>
        <VibeOffer status={vibe.status} onSkipped={vibe.reload} />
      </Main>
    </div>
  );
}
