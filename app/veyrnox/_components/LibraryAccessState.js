'use client';
import { useI18n } from '../../../components/I18nProvider';

import { AppNav } from './NavBar';
import { Main } from './Main';

const BAR = 'vx-shimmer bg-vx-panel';
// The real title, sentence and chips at about their widths, in rows that wrap the way
// theirs do, so the placeholder is as tall as the header will be at any screen width.
const KIND_PILLS = ['w-24', 'w-23', 'w-20', 'w-20', 'w-34'];
const VIEW_PILLS = ['w-32', 'w-28'];
const pills = (widths) => widths.map((width, i) => <div key={i} className={`${BAR} h-10 shrink-0 rounded-full ${width}`} />);

// One placeholder for every Library loading state: the route's loading.js, the
// page before it has read the session, and the page before it has read its
// history. `page` adds what sits above the grid (title and filters), so nothing moves when the real
// ones arrive. The nav above it is the real one in all three. `view` is the
// saved layout: a list is one narrow column on the page, so it is one here.
export function LibrarySkeleton({ page = false, view = 'grid' }) {
  const { t } = useI18n();
  const grid = (
    <div aria-hidden="true" className={view === 'list' ? 'grid max-w-3xl grid-cols-1 gap-3' : 'grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 xl:gap-4'}>
      {Array.from({ length: 6 }, (_, i) => <div key={i} className={`${BAR} rounded-2xl ${view === 'list' ? 'h-36' : 'aspect-[3/4]'}`} />)}
    </div>
  );
  if (!page) return grid;
  return (
    <>
      <section aria-hidden="true" className="max-w-[1400px] mx-auto px-4 sm:px-8 pt-8 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <div className={`${BAR} h-8 w-80 max-w-full rounded-xl sm:h-10 sm:w-120`} />
            <div className={`${BAR} mt-2 h-5 w-80 max-w-full rounded-full`} />
          </div>
          <div className="flex gap-2">{pills(VIEW_PILLS)}</div>
        </div>
        <div className="mt-6 flex gap-2 overflow-hidden py-1">{pills(KIND_PILLS)}</div>
        <div className="mt-3 h-11 border-b border-vx-border" />
      </section>
      <section className="max-w-[1400px] mx-auto px-4 sm:px-8 pb-16">
        <p role="status" className="sr-only">{t("app.library.loading")}</p>
        {grid}
      </section>
    </>
  );
}

export function LibraryAccessState({ loading }) {
  const { t } = useI18n();
  return (
    <div className="min-h-dvh">
      <AppNav active="library" readAccount={false} />
      <Main className={loading ? undefined : 'max-w-[1400px] mx-auto px-4 sm:px-8 py-16'} aria-busy={loading || undefined}>
        {loading ? <LibrarySkeleton page /> : <>
          <h1 className="vx-display text-[36px] sm:text-[48px]">{t("app.library.signIn")}</h1>
          <p className="mt-4 text-vx-fg-body">{t("app.library.signInHelp")}</p>
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}
            className="vx-press mt-6 rounded-full bg-vx-accent text-vx-accent-ink px-5 py-2.5 text-sm font-extrabold">
            {t("oauth.signIn")}</button>
        </>}
      </Main>
    </div>
  );
}
