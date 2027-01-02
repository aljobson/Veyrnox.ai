'use client';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../components/I18nProvider';
import { localeTag } from '../../../lib/i18n/locales.mjs';


import { useState } from 'react';
import Image from 'next/image';
import { Icon } from './Icon';
import { OddlingGalleryPreview, useCanHover, useGalleryMotionAllowed } from './OddlingGalleryPreview';
import { OddlingExploreFilters } from './OddlingExploreFilters';
import { CharacterPortrait } from './OddlingPortrait';
import { chip } from './oddlingStyles';
import {
  ODDLING_EXPLORE_DEFAULT_SOURCE,
  cardImage,
  exploreCharacters,
  heroCharacters,
  isCloseUp,
  reconcileKindFilter,
  toggleKindFilter,
} from '../_lib/oddlingExplore';

// Pressable only while the overlay shows: an unseen button must not take a tap meant for the card.
const cardAction = 'group-focus-within:pointer-events-auto group-hover:pointer-events-auto rounded-full bg-white px-3 py-1.5 text-xs font-bold text-neutral-900 hover:bg-neutral-200 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent';

/** Explore's own state, kept by the studio so it survives a trip to History. */
export function useOddlingExplore() {
  const [source, setSource] = useState(ODDLING_EXPLORE_DEFAULT_SOURCE);
  const [kind, setKind] = useState('');
  const [previewsPlaying, setPreviewsPlaying] = useState(true);
  return {
    source,
    kind,
    previewsPlaying,
    selectSource(id) { setSource(id); setKind((current) => reconcileKindFilter(id, current)); },
    selectKind(id) { setKind((current) => toggleKindFilter(current, id)); },
    togglePreviews() { setPreviewsPlaying((current) => !current); },
  };
}

// The cast on a dark stage: five cards side by side, the middle one tallest, each overlapping the next. The five dance (free puppets, no generation) unless motion is paused, reduced or off-screen.
export function OddlingHeroStrip({ onSheet, playing }) {
  const { t } = useI18n();
  return (
    <section aria-label={t("app.oddlings.explore.featured")} className="mx-auto max-w-3xl rounded-2xl bg-black px-3 py-5 sm:px-6 sm:py-7">
      <ul className="flex items-center justify-center">
        {heroCharacters().map((oddling) => (
          <li key={oddling.id} className="relative w-[22%] min-w-0 not-first:-ms-[2%] first:w-[19%] last:w-[19%] nth-[2]:z-10 nth-[3]:z-20 nth-[3]:w-[25%] nth-[4]:z-10">
            <button type="button" onClick={() => onSheet(oddling)} aria-label={t('app.oddlings.explore.hero', { name: oddling.name })} className="block w-full overflow-hidden rounded-lg shadow-2xl motion-safe:transition-[translate] motion-safe:duration-200 motion-safe:hover:-translate-y-1 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent sm:rounded-xl">
              <OddlingGalleryPreview id={oddling.id} playing={playing} className="aspect-[2/3] bg-neutral-900">
                <CharacterPortrait oddling={oddling} sizes="(max-width: 640px) 25vw, 200px" />
              </OddlingGalleryPreview>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The card holds other buttons, so it cannot itself be one. A button stretched
// over the whole card opens the sheet; Recreate and Animate sit above it.
// The card clips its preview (overflow-hidden), and an outline drawn outside the
// button's box would be clipped with it, so the focus ring is drawn inside.
// A touch screen has no hover: its cards show the name and dance while in view, and the sheet carries both actions.
function GalleryCard({ oddling, onSheet, onRecreate, onAnimate, previewsPlaying }) {
  const { t } = useI18n();
  const [active, setActive] = useState(false);
  const canHover = useCanHover();
  const closeUp = isCloseUp(oddling.id);
  return (
    <article className="group relative mb-3 break-inside-avoid overflow-hidden rounded-2xl border border-vx-border bg-white"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setActive(true); }} onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)} onBlur={() => setActive(false)}>
      <div className={`relative overflow-hidden ${closeUp ? 'aspect-[4/5]' : 'aspect-[2/3]'}`}>
        <div className={`absolute top-0 aspect-[2/3] ${closeUp ? 'inset-x-[-32%]' : 'inset-x-0'}`}>
          <OddlingGalleryPreview id={oddling.id} image={cardImage(oddling.id)} playing={previewsPlaying && (active || !canHover)} onDemand className="h-full w-full">
            <Image src={cardImage(oddling.id)} alt={t('app.oddlings.portrait', { name: oddling.name })} width={1024} height={1536} sizes="(max-width: 640px) 60vw, 380px" className="h-full w-full object-contain" />
          </OddlingGalleryPreview>
        </div>
      </div>
      <button type="button" onClick={() => onSheet(oddling)} aria-label={t('app.oddlings.explore.card', { name: oddling.name })} className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-solid focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-vx-accent" />
      <h3 className="sr-only text-sm font-bold text-neutral-900 pointer-coarse:not-sr-only pointer-coarse:px-3 pointer-coarse:pb-3">{oddling.name}</h3>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-black/90 via-black/70 to-transparent p-3 pt-12 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:hidden">
        <p className="text-base font-extrabold leading-tight text-white" aria-hidden="true">{oddling.name}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => onRecreate(oddling)} className={cardAction}>{t("oddlings.recreate")}</button>
          <button type="button" onClick={() => onAnimate(oddling)} className={cardAction}>{t("oddlings.detail.animateThis")}</button>
        </div>
      </div>
    </article>
  );
}

export function OddlingExplore({ explore, onSheet, onRecreate, onAnimate }) {
  const { t, locale } = useI18n();
  const motionAllowed = useGalleryMotionAllowed();
  const gallery = exploreCharacters(explore.source, explore.kind);
  const { previewsPlaying } = explore;
  return (
    <>
      <OddlingExploreFilters source={explore.source} kind={explore.kind} onSource={explore.selectSource} onKind={explore.selectKind} />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold text-vx-fg-muted">{t(pluralKey(t, locale, 'app.oddlings.explore.count', gallery.length), { count: locale === 'en' ? gallery.length : gallery.length.toLocaleString(localeTag(locale)) })}</p>
        <button type="button" aria-pressed={previewsPlaying} title={t("app.oddlings.explore.help")} onClick={explore.togglePreviews} className={`${chip(false)} inline-flex items-center gap-1.5`}><Icon name={previewsPlaying ? 'pause' : 'play'} size={14} />{previewsPlaying ? t("app.oddlings.explore.pause") : t("app.oddlings.explore.play")}</button>
      </div>
      {/* At most 2, 3 or 4 columns, and never a card narrower than on the smallest phone: the builder beside them can take most of the window. */}
      <div className="mt-3 gap-3 [columns:2_8.5rem] xl:[columns:3_8.5rem] 2xl:[columns:4_8.5rem]">
        {gallery.map((oddling) => <GalleryCard key={oddling.id} oddling={oddling} onSheet={onSheet} onRecreate={onRecreate} onAnimate={onAnimate} previewsPlaying={previewsPlaying && motionAllowed} />)}
      </div>
    </>
  );
}
