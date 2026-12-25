'use client';
import { useEffect, useRef } from 'react';

// `inset`: the field sits inside the one Create box, so it takes that box's smaller inner corner.
export function PromptBox({ inset = false, value, onChange, footer, counter, replacement, children, ...props }) {
  const textarea = useRef(null);
  useEffect(() => {
    const field = textarea.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 240)}px`;
  }, [value, replacement]);
  return <div className={`${inset ? 'rounded-xl bg-vx-base' : 'rounded-2xl bg-vx-panel'} border border-vx-border focus-within:border-vx-accent`}>
    {replacement || <textarea {...props} ref={textarea} dir="auto" rows={3} value={value} onChange={onChange}
      className="block max-h-60 w-full resize-none overflow-y-auto scroll-mt-24 rounded-t-2xl bg-transparent p-4 text-sm text-vx-fg outline-hidden placeholder:text-vx-fg-faint" />}
    {children}
    <div className="flex flex-wrap items-center gap-1 border-t border-vx-border px-2 py-1">
      {footer}
      <div className="ms-auto shrink-0 pe-2">{counter}</div>
    </div>
  </div>;
}
