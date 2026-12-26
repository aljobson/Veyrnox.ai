'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { getFreshAccessToken, getStoredSession, onSessionChange, signOut } from '../../lib/authClient';
import { ConfirmDialog } from './ConfirmDialog';
import { accountLabel } from '../_lib/account.js';
import { feedbackLinks } from '../_lib/feedbackLinks.mjs';
import { useI18n } from '../../../components/I18nProvider';

// The sidebar and the studio menu already list every destination; the account
// menu keeps only the way in and the things that belong to the person.
const ACCOUNT_LINKS = [
  { href: '/app', label: 'Open Studio' },
  { href: '/app/credits', label: 'Credits' },
  { href: '/app/account', label: 'Account & security' },
];

// A string, so the snapshot is equal between reads of the same session. The
// stored session, expiry or not: an expired access token with a live refresh
// token is still a signed-in person, and the mount effect below refreshes it.
// getSession() said null for that hour, so the nav offered "Log in" to someone
// the next page would sign straight back in (audit 2026-10-09, A-03).
const storedAccount = () => JSON.stringify(accountLabel(getStoredSession()));
const noAccount = () => 'null';
const clientReady = () => true;
const serverPending = () => false;

// `account` is optional: pass one (AppNav does, so the email can come from
// /api/v1/account when the stored session carries none). The marketing nav
// passes nothing and reads the session on its own.
export function NavAuthButtons({ account: given }) {
  const stored = useSyncExternalStore(onSessionChange, storedAccount, noAccount);
  const hydrated = useSyncExternalStore(onSessionChange, clientReady, serverPending);
  const sessionAccount = useMemo(() => JSON.parse(stored), [stored]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { t, href } = useI18n();
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const links = ACCOUNT_LINKS;

  const account = given || sessionAccount;
  // Refresh an expired access token on mount. setSession notifies the store,
  // so a refresh that is refused (revoked, reused) turns the menu into Log in.
  useEffect(() => { getFreshAccessToken().catch(() => null); }, []);

  // Close on Escape or a click anywhere outside the menu. Escape hands focus
  // back to the button: the link it was on is about to leave the page.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      triggerRef.current?.focus();
    };
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [menuOpen]);

  // Marketing pages cannot read localStorage during SSR. Hold the same space
  // until the first client snapshot instead of briefly telling a signed-in
  // person to log in or sign up.
  if (given === undefined && !hydrated) {
    return <span aria-hidden="true" className="h-11 w-24 animate-pulse rounded-full bg-vx-panel" />;
  }

  function openAuth(mode) {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail: { mode } }));
  }

  if (account) {
    return (
      <div ref={wrapRef} className="relative">
        {/* A button that shows and hides a short list of links. Not an ARIA
            menu: that role promises arrow keys and typeahead, and this has Tab. */}
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-controls="vx-account-menu"
          aria-label={t('public.account.name', { name: account.name })}
          className="flex min-h-11 items-center gap-2 rounded-full py-1 pe-1 ps-1 text-sm font-semibold text-vx-fg-body hover:bg-vx-fg/[0.05] hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent sm:pe-3"
        >
          <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-vx-accent text-vx-accent-ink font-extrabold">
            {account.initial}
          </span>
          <span className="hidden sm:inline max-w-[12rem] truncate">{account.name}</span>
        </button>

        {menuOpen && (
          <div
            id="vx-account-menu"
            className="vx-menu-in origin-top-right rtl:origin-top-left absolute end-0 top-full mt-2 max-h-[calc(100dvh-5rem)] w-60 overflow-y-auto rounded-xl border border-vx-border bg-vx-panel p-1.5 shadow-2xl z-50"
          >
            <div className="mb-1 border-b border-vx-border px-3 py-2">
              <div className="break-words text-sm font-bold text-vx-fg">{account.name}</div>
              {account.email && account.email !== account.name && (
                <div className="break-all text-xs text-vx-fg-muted">{account.email}</div>
              )}
            </div>
            {links.map((l) => (
              <Link
                key={l.href}
                href={href(l.href)}
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-3 py-2 text-sm text-vx-fg-body hover:bg-vx-fg/[0.05] hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent"
              >
                {t.label(l.label)}
              </Link>
            ))}
            {/* Rate the app (only with a configured store listing) and the public feature board. */}
            {feedbackLinks().map((l) => (
              <a
                key={l.key}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                data-menu-feedback={l.key}
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-3 py-2 text-sm text-vx-fg-body hover:bg-vx-fg/[0.05] hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent"
              >
                {l.key === 'rate' ? t('public.account.rateApp') : t('public.account.requestFeature')}<span className="sr-only"> {t('public.account.newTab')}</span>
              </a>
            ))}
            <button
              type="button"
              // Focus goes to the account button first: this one unmounts with the
              // list, and the dialog returns focus to whatever held it on opening.
              onClick={() => { triggerRef.current?.focus(); setMenuOpen(false); setConfirming(true); }}
              className="block min-h-11 w-full rounded-lg px-3 py-2 text-start text-sm text-vx-fg-body hover:bg-vx-fg/[0.05] hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent"
            >
              {t('public.account.signOut')}
            </button>
          </div>
        )}

        {confirming && <SignOutDialog onCancel={() => setConfirming(false)} />}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => openAuth('sign_in')}
        className="inline-flex min-h-11 items-center text-vx-fg-body text-sm font-semibold px-2 sm:px-3 py-2 hover:text-vx-fg"
      >
        {t('ui.logIn')}
      </button>
      <button
        type="button"
        onClick={() => openAuth('sign_up')}
        className="vx-press inline-flex min-h-11 items-center rounded-full bg-vx-accent text-vx-accent-ink text-sm font-bold px-4 sm:px-5 py-2.5 hover:bg-vx-accent-hover"
      >
        {t('ui.signUp')}
      </button>
    </>
  );
}

// Sign-out revokes the session in Supabase, so one misplaced click is asked about first.
export function SignOutDialog({ onCancel }) {
  const { t, href } = useI18n();
  const [leaving, setLeaving] = useState(false);
  function confirmSignOut() {
    setLeaving(true);
    signOut()
      .then(() => window.location.replace(href('/?auth=sign_in')))
      .catch(() => {
        // Revoking upstream failed; the local session is gone either way,
        // so land on the same sign-in surface rather than a dead nav.
        window.location.replace(href('/?auth=sign_in'));
      });
  }
  return (
    <ConfirmDialog
      title={t('public.account.signOutTitle')}
      body={t('public.account.signOutBody')}
      confirmLabel={leaving ? t('public.account.signingOut') : t('public.account.signOut')}
      onConfirm={confirmSignOut}
      onCancel={onCancel}
    />
  );
}
