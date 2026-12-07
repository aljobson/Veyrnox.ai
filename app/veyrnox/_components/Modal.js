'use client';
import { useEffect, useRef } from 'react';

// The sign-in and two-factor prompts are ordinary fixed elements marked with this attribute. A modal dialog makes
// everything outside it inert and sits above all non-top-layer content, so a prompt that opened while a modal was
// open would be unreachable. The modal steps aside (closes, keeping its React state) while a prompt is on screen
// and reopens when it goes.
const AUTH_PROMPT = '[data-auth-prompt]';

/**
 * Native modal supplies keyboard containment and an inert background, and
 * renders in the top layer, so no ancestor can clip or re-anchor it.
 * `instant` skips the entrance, for a dialog a keystroke opens.
 */
export function Modal({ children, onCancel, initialFocusRef, restoreFocusRef, instant = false, className = '', ...labels }) {
  const ref = useRef(null);
  const pressedOnScrim = useRef(false);
  // Opened once per mount. A caller that swaps its focus target (the persona
  // list and its form) used to close and reopen the dialog, which now would
  // replay the entrance; only the focus moves.
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    const sync = () => {
      const blocked = !!document.querySelector(AUTH_PROMPT);
      if (blocked && dialog.open) dialog.close();
      else if (!blocked && !dialog.open) dialog.showModal();
    };
    sync();
    const watch = new MutationObserver(sync);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      // A pointer dismissal must not steal focus from the person's next target.
      const restoreFocus = restoreFocusRef?.current !== false;
      if (!restoreFocus && dialog.contains(document.activeElement)) document.activeElement.blur();
      dialog.close();
      if (restoreFocus && previous?.isConnected) previous.focus();
    };
  }, [restoreFocusRef]);
  useEffect(() => {
    initialFocusRef?.current?.focus();
  }, [initialFocusRef]);
  function containTab(event) {
    if (event.key !== 'Tab') return;
    const dialog = ref.current;
    const items = [...dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
      .filter(node => !node.matches(':disabled') && node.tabIndex >= 0 && node.getClientRects().length);
    const first = items[0], last = items.at(-1);
    if (!first) { event.preventDefault(); dialog.focus(); return; }
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault(); first.focus();
    }
  }
  return <dialog ref={ref} tabIndex={-1} onKeyDown={containTab} {...labels}
    className={`${instant ? '' : 'vx-overlay '}fixed inset-0 m-0 h-dvh w-screen max-h-none max-w-none border-0 text-vx-fg bg-black/70 backdrop:bg-transparent hidden open:flex ${className}`}
    onCancel={event => { event.preventDefault(); if (restoreFocusRef) onCancel(event); else onCancel(); }}
    // The press must start on the scrim too: a text selection dragged out of
    // a field and released on the scrim is a click on the dialog.
    onMouseDown={event => { pressedOnScrim.current = event.target === event.currentTarget; }}
    onClick={event => { if (pressedOnScrim.current && event.target === event.currentTarget) { if (restoreFocusRef) onCancel(event); else onCancel(); } }}>
    {children}
  </dialog>;
}
