'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';

// The room the panel needs above its button before it opens upwards, over the picture: its tallest height and the top bar.
const ROOM_ABOVE = 400;

/**
 * Everything a Library card can do besides Download, behind one button. Not role="menu": some entries are forms.
 * The panel stays open while a dialog one of its entries opened is up, because hiding it would hide that dialog. Once opened it is hidden, never unmounted:
 * a paid entry holds its request and idempotency key, and a new key after a lost reply could charge twice.
 */
export function LibraryCardMenu({ name, children }) {
  const { t } = useI18n();
  const id = useId();
  const root = useRef(null), button = useRef(null);
  const [open, setOpen] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => {
      if (!root.current?.contains(event.target) && !document.querySelector('dialog[open]')) setOpen(null);
    };
    const key = (event) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      setOpen(null);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const label = `${t('public.vey.more')}: ${name}`;
  const toggle = () => {
    setMounted(true);
    setOpen(open ? null : button.current.getBoundingClientRect().top > ROOM_ABOVE ? 'up' : 'down');
  };

  return (
    <div ref={root} className="relative shrink-0">
      <button ref={button} type="button" data-testid="library-more" aria-expanded={!!open} aria-controls={mounted ? id : undefined} aria-label={label} onClick={toggle}
        className="grid size-11 place-items-center rounded-full text-vx-fg-muted hover:bg-vx-panel-raised hover:text-vx-fg aria-expanded:bg-vx-panel-raised aria-expanded:text-vx-fg">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {mounted ? (
        <div hidden={!open} id={id} role="group" aria-label={label}
          className={`absolute end-0 z-30 max-h-80 w-56 max-w-[calc(50vw-1rem)] overflow-y-auto rounded-xl border border-vx-border bg-vx-panel p-1 shadow-2xl sm:max-w-none ${open === 'up' ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

// One entry of the panel, whatever element it is.
export const MENU_ITEM = 'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-sm font-semibold text-vx-fg hover:bg-vx-panel-raised focus-visible:bg-vx-panel-raised disabled:opacity-50';
