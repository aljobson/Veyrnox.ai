'use client';
import { useEffect, useRef } from 'react';

export function PromptBox({ value, onChange, footer, count, max, replacement, children, ...props }) {
  const textarea = useRef(null);
  useEffect(() => {
    const field = textarea.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 240)}px`;
  }, [value, replacement]);
  return <div className="rounded-2xl border border-vx-border bg-vx-panel focus-within:border-vx-accent">
    {replacement || <textarea {...props} ref={textarea} dir="auto" rows={3} value={value} onChange={onChange}
      className="block max-h-60 w-full resize-none overflow-y-auto scroll-mt-24 rounded-t-2xl bg-transparent p-4 text-sm text-vx-fg outline-hidden placeholder:text-vx-fg-faint" />}
    {children}
    <div className="flex items-center gap-1 border-t border-vx-border px-2 py-1">
      {footer}
      <span className="ms-auto shrink-0 pe-2 font-vx-mono text-[11px] text-vx-fg-muted">{count}/{max}</span>
    </div>
  </div>;
}
