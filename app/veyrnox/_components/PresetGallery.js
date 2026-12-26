'use client';
import { useEffect, useState } from 'react';
import { PresetCard } from './PresetCard';
import { TemplateRoller } from './TemplateRoller';
import { QUICK_PRESET_CATEGORIES } from '../_lib/tokens.js';
import { cardsIn, useTemplateCards, useTemplateSearch } from '../_lib/useTemplates';
import { useCatalog } from '../_lib/useCatalog';
import { usePopularTemplates } from '../_lib/usePopularTemplates';
import { useI18n } from '../../../components/I18nProvider';
import { rankByTaste } from '../../../lib/creatorWords.js';

const TEMPLATE_BATCH_SIZE = 50;

// The preset filter and grid, shared by the public /presets page and the
// studio's Explore tab so the two never drift apart.
// `taste` is the person's vibe check answers (ADR-0251), or null: templates that fit come first and nothing else changes.
// The cards come from /api/templates, not the bundle; `initial` ({ templates, categories }) is what the server page already
// rendered, so the public page has its templates in the first HTML and the list does not blink in.
export function PresetGallery({ size = 'lg', columns = 'lg:columns-3', taste = null, initial = null, kind = null }) {
  const { t } = useI18n();
  const [cat, setCat] = useState('ALL');
  const [query, setQuery] = useState('');
  const [allCategoriesOpen, setAllCategoriesOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(TEMPLATE_BATCH_SIZE);
  const [crunPreviewCount, setCrunPreviewCount] = useState(null);
  const { models } = useCatalog();
  const loaded = useTemplateCards();
  const { templates: allCards, categories: everyCategory } = loaded.ready || !initial ? loaded : initial;
  // `kind` ('image' or 'video') narrows the gallery to that kind; null shows every template (the studio's Explore tab).
  const isKind = (card) => (kind === 'image' ? card.kind === 'image' : card.kind !== 'image');
  const cards = kind ? allCards.filter(isKind) : allCards;
  const present = new Set(cards.map((card) => card.category));
  const allCategories = kind ? everyCategory.filter((c) => c === 'ALL' || c === 'NEW' || present.has(c)) : everyCategory;
  const popularIds = usePopularTemplates();
  // Popular (ADR-0072) is a ranking, not a home category: it appears only once some template has enough use to rank, in rank order.
  const popular = popularIds.map((id) => cards.find((preset) => preset.id === id)).filter(Boolean);
  const categories = popular.length ? ['ALL', 'NEW', 'POPULAR', ...allCategories.slice(2)] : allCategories;
  const quickCategories = categories.filter((category) => QUICK_PRESET_CATEGORIES.includes(category));
  const shownCategories = allCategoriesOpen
    ? categories
    : [...quickCategories, ...(quickCategories.includes(cat) ? [] : [cat])];
  const list = cat === 'POPULAR' ? popular : cardsIn(cards, cat);
  const matches = useTemplateSearch(list, query);
  const ordered = rankByTaste(matches, taste, (p) => p.taste ?? '');
  // The roller offers a quick sample of the video-backed gallery below.
  const rollerPresets = ordered.filter((preset) => preset.clipKey).slice(0, 48);
  useEffect(() => {
    let live = true;
    fetch('/api/template-catalog?summary=1')
      .then(response => response.ok ? response.json() : null)
      .then(body => { if (live && Number.isInteger(body?.total) && body.total >= 0) setCrunPreviewCount(body.total); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return (
    <>
      <label className="block max-w-xl">
        <span className="text-[15px] font-bold tracking-tight">{t('presets.search.label')}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setVisibleCount(TEMPLATE_BATCH_SIZE); }}
          placeholder={t('presets.search.placeholder')}
          className="mt-3 w-full rounded-xl border border-vx-field bg-vx-panel px-4 py-3 text-[16px] text-vx-fg placeholder:text-vx-fg-muted focus:border-vx-accent focus:outline-hidden focus:ring-2 focus:ring-vx-accent/30"
        />
      </label>
      <div className="mt-7 mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-bold tracking-tight">{t('presets.categories.title')}</h2>
        <button
          type="button"
          onClick={() => setAllCategoriesOpen((open) => !open)}
          aria-expanded={allCategoriesOpen}
          aria-controls="template-category-filters"
          className="vx-press inline-flex min-h-11 items-center rounded-full border border-dashed border-vx-border px-4 text-[14px] font-semibold text-vx-fg-muted hover:border-vx-accent hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent"
        >
          {t('presets.filter')}
        </button>
      </div>
      <div id="template-category-filters" className="flex flex-wrap gap-2" role="group" aria-label={t('presets.filter')}>
        {shownCategories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => { setCat(c); setVisibleCount(TEMPLATE_BATCH_SIZE); }}
            aria-pressed={cat === c}
            className="vx-press inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-vx-border px-4 text-[14px] font-semibold text-vx-fg-body hover:border-vx-fg-muted aria-pressed:border-vx-accent aria-pressed:bg-vx-accent aria-pressed:text-vx-accent-ink"
          >
            {t.messages[`presets.cat.${c}`] ?? c}
          </button>
        ))}
      </div>
      {(!query.trim() || ordered.length > 0) && <p className="mt-8 mb-6 text-[14px] text-vx-fg-muted" aria-live="polite">
        {crunPreviewCount === null
          ? t('presets.runnableCount', { count: matches.length.toLocaleString() })
          : t('presets.countWithCrun', { ready: matches.length.toLocaleString(), previews: crunPreviewCount.toLocaleString() })}
      </p>}
      <TemplateRoller presets={rollerPresets} catalog={models} className="mb-10" />
      <div id="preset-gallery-results" className={`max-sm:grid max-sm:grid-cols-2 max-sm:items-start max-sm:gap-x-3 max-sm:gap-y-6 sm:columns-2 ${columns} sm:gap-6 sm:[&>a]:mb-10 [&>a]:break-inside-avoid`}>
        {ordered.slice(0, visibleCount).map((p) => (
          <PresetCard key={p.id} preset={p} catalog={models} size={size} />
        ))}
      </div>
      {/* A search with no match said nothing at all (QA 2026-12-06). */}
      {ordered.length === 0 && <p role="status" className="py-10 text-center text-vx-fg-muted">{t('presets.search.empty')}</p>}
      {visibleCount < matches.length && <div className="mt-4 text-center">
        <p className="mb-3 text-sm text-vx-fg-muted" aria-live="polite">{t('presets.showing', { shown: Math.min(visibleCount, matches.length), total: matches.length })}</p>
        <button type="button" aria-controls="preset-gallery-results" onClick={() => setVisibleCount((count) => count + TEMPLATE_BATCH_SIZE)} className="rounded-full border border-vx-border px-6 py-3 font-semibold hover:border-vx-accent">{t('presets.more')}</button>
      </div>}
    </>
  );
}
