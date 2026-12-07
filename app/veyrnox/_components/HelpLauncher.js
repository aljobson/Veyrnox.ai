'use client';
import { useSyncExternalStore } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import {
  helpLauncherServerState,
  helpLauncherState,
  requestHelpToggle,
  subscribeHelpLauncher,
} from '../_lib/veyHelpLauncher';

// The helper's one entry point, docked in the header. It renders only while the helper is mounted
// (desktop widths, not behind the hard paywall, not in the editor, which has its own launcher).
export function HelpLauncher({ className = '' }) {
  const { t } = useI18n();
  const { available, open } = useSyncExternalStore(subscribeHelpLauncher, helpLauncherState, helpLauncherServerState);
  if (!available) return null;
  const label = open ? t('public.vey.close') : t('public.vey.open');
  return (
    <button
      type="button"
      data-testid="assistant-launcher"
      data-help-launcher
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={requestHelpToggle}
      className={`vx-side-row inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-vx-border text-sm font-black text-vx-fg-muted hover:border-vx-accent hover:text-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent pointer-coarse:h-11 pointer-coarse:w-11 ${open ? 'border-vx-accent text-vx-accent' : ''} ${className}`}
    >
      <span aria-hidden="true">?</span>
    </button>
  );
}
