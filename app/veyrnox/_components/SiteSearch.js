'use client';
import { tOr, pluralKey } from '../../../lib/i18n/translate.mjs';

import { cn } from '../../../lib/utils';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FAQ, MODELS as MODELS_FALLBACK, SITE_PAGES, isShelfModel, modelWorkspaceHref, navHref, presetCredits, presetTitle, templateHref } from '../_lib/tokens';
import { loadTemplateCards } from '../_lib/useTemplates';
import { searchIndex, MIN_QUERY } from '../_lib/searchIndex';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { useOddlingsPublic } from './OddlingsPublicFlag';
import { faqAnswerKey } from '../../../lib/i18n/priceWordingKeys.mjs';
import { useReceiptLayout } from '../_lib/useReceiptLayout';
import { useI18n } from '../../../components/I18nProvider';

const SEARCH_STARTERS = [
  { title: 'Create', detail: 'Start an image, video or audio generation', href: '/app/create' },
  { title: 'Tools', detail: 'Begin with a file you already own', href: '/tools' },
  { title: 'Templates', detail: 'Start from a proven treatment', href: '/presets' },
];

// Site-wide search. Everything this site contains is either a route, a
// catalog row, a preset or an FAQ answer, and all four fit in memory — so
// this is a client-side index, not a search service. Models come from the
// live catalog on first open and fall back to tokens.js.

const FALLBACK_MODELS = MODELS_FALLBACK.filter((model) => !model.staged);

// `presets` is the template catalog, loaded on first open (see SearchOverlay) so
// the nav on every page does not ship it.
function staticIndex(models, oddlingsPublic, t, presets = [], receipt = false) {
  return [
    ...SITE_PAGES.map((p) => ({
      group: 'Pages',
      title: t.label(p.label),
      detail: tOr(t, `search.page.${p.href === '/' ? 'home' : p.href.slice(1).replaceAll('/', '-')}`, p.description),
      href: navHref(p, oddlingsPublic),
    })),
    ...presets.map((p) => ({
      group: 'Templates',
      title: presetTitle(p.name),
      detail: t('search.templateDetail', { category: tOr(t, `presets.cat.${p.category}`, p.category), model: p.model, credits: presetCredits(p, models) }),
      href: templateHref(p),
    })),
    ...FAQ.map((f, i) => ({
      group: 'FAQ',
      title: tOr(t, `home.faq.${i}.q`, f.q),
      detail: tOr(t, faqAnswerKey(i, receipt), f.a),
      href: '/#faq',
    })),
  ];
}

function modelsToIndex(models, t) {
  // Search offers what Create sells: the Clip Editor lives in the Library, and
  // Auto Short stays out until its flag comes off (isShelfModel).
  return models.filter((m) => isShelfModel(m.capabilities)).filter((m) => !m.staged).map((m) => ({
    group: 'Models',
    title: m.name,
    detail: t('search.modelDetail', { type: tOr(t, `model.mode.${m.modality || m.kind}`, tOr(t, `home.models.${m.modality || m.kind}`, m.modality || m.kind || t('home.models.image'))), credits: m.credits, premium: m.gated ? t('search.premiumDetail', { premium: t('home.models.premium') }) : '' }),
    href: modelWorkspaceHref(m),
  }));
}

export function SiteSearch({ className = '' }) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-print="hide"
        aria-label={t('ui.searchAria')}
        className={cn('inline-flex h-11 items-center gap-2 rounded-full border border-vx-border px-3 text-[13px] font-semibold text-vx-fg-muted transition-colors hover:border-vx-accent hover:text-vx-fg', className)}
      >
        <Icon name="search" size={14} />
        <span className="hidden md:inline">{t('ui.search')}</span>
      </button>
      {open && <SearchOverlay onClose={() => setOpen(false)} />}
      <SearchHotkey onOpen={() => setOpen(true)} />
    </>
  );
}

// ⌘K / Ctrl-K, and `/` when the visitor is not already typing somewhere.
function SearchHotkey({ onOpen }) {
  useEffect(() => {
    function onKey(e) {
      const typing = /^(input|textarea|select)$/i.test(e.target?.tagName || '') || e.target?.isContentEditable;
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        onOpen();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpen]);
  return null;
}

function SearchOverlay({ onClose }) {
  const router = useRouter();
  const { t, href, locale } = useI18n();
  const receipt = useReceiptLayout();
  const oddlingsPublic = useOddlingsPublic();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [models, setModels] = useState(null);
  const [presets, setPresets] = useState([]);
  const inputRef = useRef(null);

  // Template cards come from the API, and only once search is opened. Search still works for pages, models and FAQ without them.
  useEffect(() => {
    let cancelled = false;
    loadTemplateCards().then((result) => { if (!cancelled && result) setPresets(result.templates); });
    return () => { cancelled = true; };
  }, []);

  // Live catalog, with the bundled list as the floor so search works offline.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/catalog', { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.models) && data.models.length) setModels(data.models);
      } catch {
        // Fallback below.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const index = useMemo(
    () => [...staticIndex(models || FALLBACK_MODELS, oddlingsPublic, t, presets, receipt), ...modelsToIndex(models || FALLBACK_MODELS, t)],
    [models, oddlingsPublic, t, presets, receipt],
  );
  const results = useMemo(() => searchIndex(index, query), [index, query]);

  const go = useCallback(
    (item) => {
      if (!item) return;
      onClose();
      router.push(href(item.href));
    },
    [onClose, router, href],
  );

  function onKeyDown(e) {
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); go(results[cursor]); }
  }

  function clearQuery() {
    setQuery('');
    setCursor(0);
    inputRef.current?.focus();
  }

  const short = query.trim().length > 0 && query.trim().length < MIN_QUERY;

  return (
    // A native modal, not a fixed div: the trigger sits in the nav, whose
    // backdrop blur makes the nav the containing block for anything `fixed`
    // inside it, so the old scrim covered a strip under the nav and left the
    // page lit behind the panel. The top layer also brings focus containment
    // and hands focus back to whatever opened it.
    <Modal
      aria-label={t('ui.searchAria')}
      data-print="hide"
      onCancel={onClose}
      initialFocusRef={inputRef}
      instant
      className="items-start justify-center px-4 pt-[12vh] backdrop-blur-xs"
    >
      <div className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-vx-border bg-vx-panel shadow-2xl">
        <div className="flex items-center gap-3 border-b border-vx-border px-4">
          <Icon name="search" className="text-vx-fg-muted" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="vx-search-results"
            aria-activedescendant={results.length ? `vx-search-opt-${cursor}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={onKeyDown}
            placeholder={t('search.placeholder')}
            aria-label={t('search.queryAria')}
            className="w-full bg-transparent px-2 py-4 text-[15px] text-vx-fg -outline-offset-2 placeholder:text-vx-fg-faint"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('search.close')}
            className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vx-fg-muted hover:text-vx-fg"
          >
            <Icon name="close" />
          </button>
        </div>

        <div id="vx-search-results" className="max-h-[52vh] overflow-y-auto" role={query.trim() && results.length ? 'listbox' : 'region'} aria-label={t('search.results')}>
          {query.trim() === '' ? (
            <div className="px-5 py-5">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-vx-fg-muted">Where do you want to go?</p>
              <div className="grid gap-2 sm:grid-cols-3">
                {SEARCH_STARTERS.map((item) => (
                  <button key={item.href} type="button" onClick={() => go(item)} className="vx-press min-h-20 rounded-xl border border-vx-border p-3 text-start hover:border-vx-accent">
                    <strong className="block text-sm text-vx-fg">{item.title}</strong>
                    <span className="mt-1 block text-xs leading-4 text-vx-fg-muted">{item.detail}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : results.length === 0 && short ? (
            <p className="px-5 py-6 text-[13px] text-vx-fg-muted">
              {t('search.keepTyping', { n: MIN_QUERY })}
            </p>
          ) : results.length === 0 ? (
            <div className="px-5 py-6 text-center" aria-live="polite">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-vx-base text-vx-fg-muted" aria-hidden="true">⌕</span>
              <p className="mt-3 text-sm font-extrabold text-vx-fg">No exact match for “{query.trim()}”</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-vx-fg-muted">Try a model, task or page name, or clear the search and browse the main creation tools.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={clearQuery} className="vx-press min-h-11 rounded-xl bg-vx-accent px-4 text-xs font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover">
                  Clear search
                </button>
                <button type="button" onClick={() => go({ href: '/tools' })} className="vx-press min-h-11 rounded-xl border border-vx-border px-4 text-xs font-extrabold text-vx-fg hover:border-vx-accent">
                  Browse tools
                </button>
              </div>
            </div>
          ) : (
            results.map((item, i) => (
              <button
                key={`${item.group}:${item.title}:${item.href}`}
                type="button"
                id={`vx-search-opt-${i}`}
                role="option"
                aria-selected={i === cursor}
                // Focus stays in the input; the listbox is driven by
                // aria-activedescendant, so options must not be tab stops.
                tabIndex={-1}
                onMouseEnter={() => setCursor(i)}
                onClick={() => go(item)}
                className={`flex w-full items-start gap-3 px-5 py-3 text-start transition-colors ${
                  i === cursor ? 'bg-vx-accent/[0.08]' : 'hover:bg-vx-accent/[0.05]'
                }`}
              >
                <span className="mt-0.5 w-[62px] shrink-0 font-vx-mono text-[9px] uppercase tracking-[0.12em] text-vx-fg-muted">
                  {tOr(t, `search.group.${item.group}`, item.group)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-bold text-vx-fg">{item.title}</span>
                  {item.detail && (
                    <span className="mt-0.5 block truncate text-[12px] text-vx-fg-muted">{item.detail}</span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-vx-border px-5 py-2.5 font-vx-mono text-[9.5px] tracking-[0.12em] text-vx-fg-faint">
          <span>{t('search.keys')}</span>
          <span aria-live="polite" aria-atomic="true">{t(pluralKey(t, locale, 'search.count', results.length), { n: results.length })}</span>
        </div>
      </div>
    </Modal>
  );
}
