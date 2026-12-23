'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FilmPlayer } from './FilmPlayer';
import { BREAKTHROUGH_FILM, LANDING_FILM } from '../_lib/film';

export function ScreeningStage({ copy }) {
  const [activeReel, setActiveReel] = useState('breakthrough');
  const isBreakthrough = activeReel === 'breakthrough';

  function handleTabKey(event) {
    const nextReel = {
      ArrowLeft: isBreakthrough ? 'product' : 'breakthrough',
      ArrowRight: isBreakthrough ? 'product' : 'breakthrough',
      Home: 'breakthrough',
      End: 'product',
    }[event.key];
    if (!nextReel) return;
    event.preventDefault();
    setActiveReel(nextReel);
    requestAnimationFrame(() => document.getElementById(`tab-${nextReel}`)?.focus());
  }

  return (
      <div className="vx-surface rounded-2xl p-5 sm:p-8 lg:p-10">
        <div className="flex flex-col justify-between gap-6 border-b border-vx-border pb-6 md:flex-row md:items-end">
          <div>
            <p className="font-vx-mono text-xs font-bold text-vx-money vx-num">
              {isBreakthrough ? '5s' : '15s'}
            </p>
            <h2 id="screening-title" className="vx-display mt-3 text-[34px] sm:text-[48px] lg:text-[58px] text-balance">
              {isBreakthrough ? copy.breakthroughTitle : copy.productTitle}
            </h2>
          </div>
          <div role="tablist" aria-label={`${copy.breakthroughTitle} / ${copy.productTitle}`} className="inline-flex items-center gap-1 self-start rounded-xl border border-vx-border bg-vx-base p-1 md:self-auto">
            <button
              type="button"
              role="tab"
              id="tab-breakthrough"
              aria-selected={isBreakthrough}
              aria-controls="panel-breakthrough"
              tabIndex={isBreakthrough ? 0 : -1}
              onClick={() => setActiveReel('breakthrough')}
              onKeyDown={handleTabKey}
              className={`vx-press cursor-pointer rounded-lg px-4 py-2 text-xs font-bold whitespace-nowrap transition-colors ${isBreakthrough ? 'bg-vx-fg text-vx-base' : 'text-vx-fg-muted hover:text-vx-fg'}`}
            >
              5s
            </button>
            <button
              type="button"
              role="tab"
              id="tab-product"
              aria-selected={!isBreakthrough}
              aria-controls="panel-product"
              tabIndex={isBreakthrough ? -1 : 0}
              onClick={() => setActiveReel('product')}
              onKeyDown={handleTabKey}
              className={`vx-press cursor-pointer rounded-lg px-4 py-2 text-xs font-bold whitespace-nowrap transition-colors ${!isBreakthrough ? 'bg-vx-fg text-vx-base' : 'text-vx-fg-muted hover:text-vx-fg'}`}
            >
              15s
            </button>
          </div>
        </div>

        {isBreakthrough ? (
          <div id="panel-breakthrough" role="tabpanel" aria-labelledby="tab-breakthrough" className="mt-8 grid items-center gap-8 lg:grid-cols-[1fr_420px] lg:gap-16">
            <div>
              <p className="sr-only">{copy.breakthroughSummary}</p>
              <ul className="max-w-[52ch] space-y-3 text-lg text-vx-fg-body leading-relaxed">
                {copy.breakthroughPoints.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              <p className="mt-6 text-lg font-bold text-vx-fg">{copy.breakthroughClose}</p>
              <Link href={copy.modelsHref} className="mt-7 inline-flex min-h-11 items-center text-[15px] font-bold text-vx-fg underline decoration-vx-border decoration-2 underline-offset-4 hover:text-vx-accent hover:decoration-vx-accent">
                {copy.exploreModels}
              </Link>
            </div>
            <div className="w-full max-w-[420px] mx-auto overflow-hidden rounded-2xl border border-vx-border bg-vx-base">
              <FilmPlayer film={BREAKTHROUGH_FILM} label={copy.breakthroughTitle} aspectRatio="9 / 16" />
            </div>
          </div>
        ) : (
          <div id="panel-product" role="tabpanel" aria-labelledby="tab-product" className="mt-8 space-y-6">
            <p className="sr-only">{copy.productSummary}</p>
            <div className="overflow-hidden rounded-2xl border border-vx-border bg-vx-base">
              <FilmPlayer film={LANDING_FILM} label={copy.productTitle} />
            </div>
          </div>
        )}
      </div>
  );
}
