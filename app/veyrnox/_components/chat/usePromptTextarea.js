'use client';
import { useLayoutEffect, useRef } from 'react';

// CSS handles wrapping and the height cap. Native caret scrolling can leave
// the last line partly hidden, especially when pasting or dictating.
export function usePromptTextarea(value, visible) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!visible || !field) return;
    if (!CSS.supports('field-sizing', 'content')) {
      field.style.height = 'auto';
      field.style.height = `${field.scrollHeight}px`;
    }
    if (field.selectionStart === value.length) field.scrollTop = field.scrollHeight;
  }, [value, visible]);
  return ref;
}
