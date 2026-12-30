'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isAppLocalePath } from '../../../lib/i18n/localeCookie.mjs';
import { ThemeToggle } from './ThemeToggle';
import { Icon, IconCard } from './Icon';
import { ToolIcon } from './ToolIcon';
import { AllToolsView } from './AllToolsView';
import { useOddlingsPublic } from './OddlingsPublicFlag';
import { navHref, SUPPORT_EMAIL } from '../_lib/tokens';
import { feedbackLinks } from '../_lib/feedbackLinks.mjs';
import { WEB_MENU_TOOL_KEY_SET, WEB_MENU_TOOL_KEYS, buildAllToolsSections } from '../_lib/toolIcons.mjs';
import { LanguageMenu } from './LanguageMenu';
import { useI18n } from '../../../components/I18nProvider';

// A visible menu keeps every destination reachable on a narrow screen.
export function MobileMenu({ items: allItems, className = '', buttonLabel = 'Menu', buttonText = '', navLabel = 'Site', activeHref, grouped = false, sharedNav = false, refer = null, languageMenu = false, feedback = false }) {
  const pathname = usePathname() || '/';
  // A route listed twice (Models is primary and in More) appears once.
  const items = useMemo(() => [...new Map(allItems.map((it) => [it.href, it])).values()], [allItems]);
  const [open, setOpen] = useState(false);
  const [showAllTools, setShowAllTools] = useState(false);
  const triggerRef = useRef(null);
  const allToolsTriggerRef = useRef(null);
  const allToolsBackRef = useRef(null);
  const showAllToolsRef = useRef(false);
  const wrapRef = useRef(null);
  const oddlingsPublic = useOddlingsPublic();
  const { t, href: localHref } = useI18n();

  useEffect(() => {
    showAllToolsRef.current = showAllTools;
  }, [showAllTools]);

  const toolItems = useMemo(() => {
    const byKey = new Map(items.filter((it) => WEB_MENU_TOOL_KEY_SET.has(it.key)).map((it) => [it.key, it]));
    return WEB_MENU_TOOL_KEYS.map((key) => byKey.get(key)).filter(Boolean);
  }, [items]);
  const otherItems = useMemo(() => items.filter((it) => !WEB_MENU_TOOL_KEY_SET.has(it.key)), [items]);

  const allToolsSections = useMemo(() => {
    if (toolItems.length === 0) return [];
    const presentKeys = new Set(toolItems.map((it) => it.key));
    const flags = {
      editor: presentKeys.has('editor'),
      publish: presentKeys.has('publish'),
      projects: items.some((it) => it.key === 'brandKit'),
    };
    return buildAllToolsSections({
      t,
      flags,
      sharedNav,
      includeToolsLauncher: true,
    });
  }, [toolItems, items, t, sharedNav]);

  // A phone menu that survives a route change covers the page you just
  // opened; close it whenever it opens a link, and on Escape.
  useEffect(() => {
    if (!open) return;
    // Lock the page behind the panel. Without this the body scrolls under an
    // open menu, which on touch reads as the menu failing to scroll rather
    // than the page moving.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Move focus into the panel so keyboard and screen-reader users start on the first destination.
    document.querySelector('#vx-mobile-menu a, #vx-mobile-menu button')?.focus();
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (showAllToolsRef.current) {
        setShowAllTools(false);
        requestAnimationFrame(() => allToolsTriggerRef.current?.focus());
        return;
      }
      setOpen(false);
      triggerRef.current?.focus();
    };
    // Tabbing past the last link leaves the panel: close it, or focus goes on behind an open menu.
    const onFocusIn = (e) => {
      if (!wrapRef.current?.contains(e.target)) {
        setShowAllTools(false);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open]);

  useEffect(() => {
    if (open && showAllTools) {
      allToolsBackRef.current?.focus();
    }
  }, [open, showAllTools]);

  const closeMenu = () => {
    setShowAllTools(false);
    setOpen(false);
  };

  const closeAllTools = () => {
    setShowAllTools(false);
    requestAnimationFrame(() => allToolsTriggerRef.current?.focus());
  };

  const renderLinks = (list) => list.map((it) => {
    // Home-page sections use a plain link, as on the marketing bar.
    // A public page that is still behind its flag links to the studio instead.
    const href = localHref(navHref(it, oddlingsPublic));
    const current = Boolean(activeHref) && href === localHref(activeHref);
    const Item = it.href.includes('#') || isAppLocalePath(pathname) !== isAppLocalePath(href) ? 'a' : Link;
    return (
      <li key={it.href}>
        <Item
          href={href}
          data-menu-row={it.href}
          onClick={closeMenu}
          aria-current={current ? 'page' : undefined}
          className={`flex items-center gap-2 rounded-xl border px-3 py-3 text-[15px] font-bold transition-colors ${
            current
              ? it.featured ? 'border-vx-accent bg-vx-accent text-vx-accent-ink' : 'vx-side-row border-transparent'
              : it.featured
                ? 'border-vx-accent/50 bg-vx-accent/10 text-vx-accent hover:bg-vx-accent/20'
                : 'vx-side-row border-transparent text-vx-fg-body'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {it.glyph && <Icon name={it.glyph} size={18} />}
            {it.featured && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
            {t.label(it.label)}
          </span>
        </Item>
      </li>
    );
  });

  const renderToolGrid = () => (
    <section aria-label={t('label.Tools')} className="vx-tool-surface -mx-4 mb-3 pb-3 pt-2" data-testid="web-tools-menu">
      <ul className="vx-tool-menu-grid">
        {toolItems.map((it) => {
          const href = localHref(navHref(it, oddlingsPublic));
          const current = Boolean(activeHref) && href === localHref(activeHref);
          const Item = it.href.includes('#') || isAppLocalePath(pathname) !== isAppLocalePath(href) ? 'a' : Link;
          const visibleName = t.label(it.label);
          return (
            <li key={it.href}>
              <Item
                href={href}
                onClick={closeMenu}
                aria-label={visibleName}
                aria-current={current ? 'page' : undefined}
                className="vx-tool-menu-item"
              >
                <ToolIcon name={it.key} size={28} />
                <span className="vx-tool-menu-label">{visibleName}</span>
              </Item>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 px-4">
        <button
          ref={allToolsTriggerRef}
          type="button"
          onClick={() => setShowAllTools(true)}
          aria-expanded={showAllTools}
          className="vx-tool-control inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-vx-border px-4 text-sm font-semibold transition-colors hover:border-vx-accent"
        >
          <span>{t('tools.allTools')}</span>
          <Icon name="arrowRight" size={14} className="rtl:-scale-x-100" />
        </button>
      </div>
    </section>
  );

  return (
    <div ref={wrapRef} className={className} data-print="hide">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (open) closeMenu();
          else setOpen(true);
        }}
        aria-expanded={open}
        aria-controls="vx-mobile-menu"
        aria-label={buttonLabel}
        className={`inline-flex h-11 items-center justify-center rounded-full border border-vx-border text-vx-fg-body hover:border-vx-accent hover:text-vx-fg ${buttonText ? 'gap-2 px-3' : 'w-11'}`}
      >
        <Icon name={open ? 'close' : 'menu'} size={18} />
        {buttonText && <span className="text-[13px] font-bold">{buttonText}</span>}
      </button>

      {open && (
        <>
          {/* Height in dvh, not `bottom-0`: the nav's backdrop blur makes it the
              containing block for `fixed` children, so top and bottom both
              measured from the 64px bar and the scrim was 0px tall. */}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={closeMenu}
            className="vx-fade-in fixed inset-x-0 top-16 z-30 h-dvh cursor-default bg-black/50"
          />
          <nav
            id="vx-mobile-menu"
            aria-label={showAllTools ? t('tools.allTools') : navLabel}
            className={`vx-drop-in fixed inset-x-0 top-16 z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-vx-border px-4 py-3 shadow-xl ${showAllTools ? 'vx-tool-surface' : 'bg-vx-base'}`}
          >
            {showAllTools ? (
              <div className="-mx-4">
                <div className="flex items-center justify-between border-b border-vx-border px-4 pb-3">
                  <button
                    ref={allToolsBackRef}
                    type="button"
                    onClick={closeAllTools}
                    className="vx-tool-control inline-flex min-h-12 items-center gap-2 rounded-xl px-2 text-sm font-semibold"
                  >
                    <Icon name="arrowLeft" size={16} className="rtl:-scale-x-100" />
                    <span>{t('tools.allTools')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeAllTools}
                    aria-label={t('ui.close')}
                    className="vx-tool-control inline-flex h-12 w-12 items-center justify-center rounded-full"
                  >
                    <Icon name="close" size={18} />
                  </button>
                </div>
                <AllToolsView
                  sections={allToolsSections}
                  activeHref={activeHref ? localHref(activeHref) : ''}
                  onSelect={closeMenu}
                  headingLevel={2}
                />
              </div>
            ) : (
              <>
                {toolItems.length > 0 && renderToolGrid()}
                {grouped ? (
                  // A mega panel: one titled column per group, in the order the
                  // groups first appear in the list.
                  <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                    {[...new Set((toolItems.length > 0 ? otherItems : items).map((it) => it.group))].map((group) => (
                      <section key={group ?? ''} aria-label={group && t.label(group)} data-menu-group={group ?? ''}>
                        {group && <p className="px-3 pb-1 text-xs font-semibold text-vx-fg-faint">{t.label(group)}</p>}
                        <ul className="grid gap-1">{renderLinks((toolItems.length > 0 ? otherItems : items).filter((it) => it.group === group))}</ul>
                      </section>
                    ))}
                  </div>
                ) : (
                  <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{renderLinks(toolItems.length > 0 ? otherItems : items)}</ul>
                )}
                {refer && <IconCard href={localHref(refer.href)} onClick={closeMenu} icon="gift" title={refer.label} hint={refer.hint} data-refer-card className="mt-3" />}
                {/* Signed in: rate the app (only with a configured store listing) and request a feature. */}
                {feedback && feedbackLinks().map((l) => (
                  <a
                    key={l.key}
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={closeMenu}
                    data-menu-feedback={l.key}
                    className="vx-side-row mt-2 flex items-center gap-2 rounded-xl border border-transparent px-3 py-3 text-[15px] font-bold text-vx-fg-body"
                  >
                    <Icon name="arrowUpRight" size={16} className="rtl:-scale-x-100" />
                    {l.key === 'rate' ? t('public.account.rateApp') : t('public.account.requestFeature')}<span className="sr-only"> {t('public.account.newTab')}</span>
                  </a>
                ))}
                {/* No support button floats over the page, so the menu carries
                    the support address (as do the footer and the help panel). */}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  onClick={closeMenu}
                  data-menu-contact
                  className="vx-side-row mt-2 flex items-center gap-2 rounded-xl border border-transparent px-3 py-3 text-[15px] font-bold text-vx-fg-body"
                >
                  <Icon name="mail" size={16} />
                  {t('chrome.contactTitle')}
                </a>
                <div className="mt-2 flex items-center justify-between border-t border-vx-border pt-3">
                  <span className="text-xs font-semibold text-vx-fg-faint">{t('ui.theme')}</span>
                  <div className="flex items-center gap-2">{languageMenu && <LanguageMenu id="vx-studio-language-menu" />}<ThemeToggle /></div>
                </div>
              </>
            )}
          </nav>
        </>
      )}
    </div>
  );
}
