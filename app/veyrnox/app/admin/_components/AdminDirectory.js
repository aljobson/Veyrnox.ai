'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { gatewayFetch } from '../../../_lib/gateway';
import { adminGroups } from '../../../../../lib/adminTabs';

/** Every section this role can open, grouped by the job it does. */
export function AdminDirectory() {
  const [permissions, setPermissions] = useState(null);
  useEffect(() => {
    let active = true;
    // Unreadable permissions keep every link: each section still refuses a role that may not open it.
    gatewayFetch('/admin/permissions').then(data => { if (active) setPermissions(data.permissions || []); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return <nav aria-label="Admin sections" className="mt-12">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-vx text-xl font-bold">Manage</h2>
      {permissions?.includes('credits.write') && <Link href="/app/admin/users#top-up"
        className="inline-flex min-h-11 items-center rounded-full bg-vx-accent px-5 text-sm font-bold text-vx-accent-ink hover:bg-vx-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
        Top up credits
      </Link>}
    </div>
    <div className="mt-4 gap-4 md:columns-2 xl:columns-3">{adminGroups(permissions).map(group => <section key={group.title} className="mb-4 break-inside-avoid rounded-2xl border border-vx-border bg-vx-panel p-5">
      <h3 className="text-sm font-semibold text-vx-fg-muted">{group.title}</h3>
      <ul className="mt-2 -mx-2">{group.items.map(item => <li key={item.id}>
        <Link href={item.href} className="flex min-h-11 flex-col justify-center rounded-xl px-2 py-2 hover:bg-vx-fg/[0.04] focus-visible:outline-2 focus-visible:outline-vx-accent">
          <span className="text-sm font-semibold text-vx-fg">{item.label}</span><span className="text-sm text-vx-fg-muted">{item.note}</span>
        </Link>
      </li>)}</ul>
    </section>)}</div>
  </nav>;
}
