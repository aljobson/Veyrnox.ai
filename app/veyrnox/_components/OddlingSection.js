'use client';

import { useId } from 'react';
import { Icon } from './Icon';

/** One folding row of the builder. The body is mounted only while open: the catalog holds several hundred pictures. */
export function OddlingSection({ icon, title, summary, open, onToggle, children, ...rest }) {
  const bodyId = useId();
  return (
    <section {...rest} className="overflow-hidden rounded-2xl border border-vx-border bg-vx-base">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle} className="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-start text-sm font-semibold text-vx-fg hover:bg-vx-fg/[0.04] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vx-accent">
          <span className="text-vx-fg-muted" aria-hidden="true">{icon}</span>
          <span className="min-w-0 flex-1 py-2">{title}</span>
          {summary && <span className="max-w-[45%] truncate text-xs font-semibold text-vx-accent">{summary}</span>}
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} className="text-vx-fg-muted" />
        </button>
      </h2>
      <div id={bodyId} hidden={!open}>{open && <div className="space-y-5 px-3.5 pb-4 pt-1">{children}</div>}</div>
    </section>
  );
}
