'use client';
import { useSyncExternalStore } from 'react';

// Library previews move while they are on screen. One switch per tab stops them all (WCAG 2.2.2: motion that
// does not stop by itself needs a pause control). Tapes stop through the attribute, clips through the listener.
let paused = false;
const listeners = new Set();
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

export const previewsPaused = () => paused;
export const onPreviewsChange = subscribe;
export function setPreviewsPaused(value) {
  paused = value;
  document.documentElement.toggleAttribute('data-vx-previews-paused', value);
  listeners.forEach((listener) => listener());
}
export const usePreviewsPaused = () => useSyncExternalStore(subscribe, previewsPaused, () => false);
