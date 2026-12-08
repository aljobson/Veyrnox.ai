'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { firstVisible } from '../../../lib/mascotDom';
import { HELP_TARGETS } from '../../../lib/productHelp';
import { mobileGuideScroll, pointerPlacement } from '../../../lib/veyPointer';

const LEAF = {
  'create.models': ['button[aria-pressed="true"]'],
  'create.duration': ['button[aria-pressed="true"]', 'button'],
  'create.aspect': ['button[aria-pressed="true"]', 'button'],
  'create.count': ['button[aria-pressed="true"]', 'button'],
  'create.consent': ['input[type="checkbox"]'],
  'create.upload': ['[data-assistant-control="create.upload"]', 'label:has(input[type="file"])'],
  'create.character': ['[role="switch"]', 'button[aria-pressed]', 'button'],
  'create.settings': ['button'], 'create.camera': ['button'],
  'oddlings.saved': ['button'],
};

function controlFor(id, options) {
  if (!HELP_TARGETS[id]) return null;
  const root = firstVisible(HELP_TARGETS[id].selector);
  if (!root) return null;
  const choices = id === 'create.models' && options.modelKind
    ? [`button[data-model-kind="${options.modelKind}"]${options.modelKind === 'video' ? '[data-requires-image="true"]' : ''}`, ...(LEAF[id] || [])]
    : LEAF[id] || [];
  for (const selector of choices) {
    const control = [...root.querySelectorAll(selector)].find((el) => el.getBoundingClientRect().width > 0);
    if (control) return control;
  }
  return root;
}

// A hidden panel is revealable only through enabled chips and a visible outer trigger.
export function canShowCreateTarget(element) {
  let anchor = element;
  for (let node = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    if ((node.hidden || style.display === 'none') && !node.matches('[data-create-chip-panel]')) return false;
    if (node.matches('[data-create-chip]')) {
      const trigger = node.querySelector(':scope > button[aria-haspopup="dialog"]');
      if (!trigger || trigger.disabled) return false;
      anchor = trigger;
    }
  }
  if (!anchor) return false;
  const rect = anchor.getBoundingClientRect();
  const style = getComputedStyle(anchor);
  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.visibility !== 'collapse';
}

export default function useVeyPointer({ reduceMotion, moveMascot, setFacing, activateTarget, clearAction, manualPosition }) {
  const [target, setTarget] = useState(null);
  const [geometry, setGeometry] = useState(null);
  const last = useRef('');
  const clear = useCallback(() => { setTarget(null); setGeometry(null); last.current = ''; }, []);
  const locate = useCallback((id, options = {}) => {
    const place = () => {
    const element = controlFor(id, options);
    if (!element) return false;
    clearAction();
    last.current = '';
    setGeometry(null);
    setTarget({ id, options });
    element.scrollIntoView({ behavior: reduceMotion || innerWidth < 640 ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
    if (options.focus && element instanceof HTMLElement) element.focus({ preventScroll: true });
    if (options.activate && HELP_TARGETS[id].canActivate) activateTarget(element, id);
    return true;
    };
    if (id.startsWith('create.')) {
      if (!HELP_TARGETS[id] || ![...document.querySelectorAll(HELP_TARGETS[id].selector)].some(canShowCreateTarget)) return false;
      window.dispatchEvent(new CustomEvent('vx:open-create-target', { detail: { target: id } }));
      requestAnimationFrame(place);
      return true;
    }
    return place();
  }, [activateTarget, clearAction, reduceMotion]);

  useEffect(() => {
    if (!target) return;
    let frame;
    let clearedGuide = false;
    const main = document.querySelector('main');
    const measure = () => {
      const element = controlFor(target.id, target.options);
      if (!element) { setGeometry(null); return; }
      const r = element.getBoundingClientRect();
      if (r.bottom < 72 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) { setGeometry(null); return; }
      const rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      const obstacle = document.querySelector('[data-vey-walkthrough]')?.getBoundingClientRect();
      const scroll = clearedGuide ? 0 : mobileGuideScroll(rect, obstacle, { width: innerWidth });
      clearedGuide = true;
      if (scroll > 0) window.scrollBy({ top: scroll, behavior: 'instant' });
      const next = { ...pointerPlacement(rect, { width: innerWidth, height: innerHeight }, obstacle, manualPosition), rect };
      const signature = JSON.stringify(next);
      if (signature === last.current) return;
      last.current = signature;
      setGeometry(next); setFacing(next.facing); moveMascot(next.position, !!manualPosition || innerWidth < 640);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    if (main) observer.observe(main);
    const guide = document.querySelector('[data-vey-walkthrough]');
    if (guide) observer.observe(guide);
    const mutation = new MutationObserver(schedule);
    if (main) mutation.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-expanded', 'class'] });
    if (guide) mutation.observe(guide, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); mutation.disconnect();
      window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, [target, moveMascot, setFacing, manualPosition]);
  return { activeTarget: target?.id, highlight: geometry?.rect, hand: geometry?.hand, point: geometry?.point, locate, clear };
}
