'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { adminGroups } from '../../../../../lib/adminTabs';

/** The sections beside this one. The admin home lists all of them. */
export function AdminTabs({ isAdmin = false, permissions = [] }) {
  const pathname = usePathname();
  const isHere = item => pathname === item.href || pathname.startsWith(`${item.href}/`);
  const group = isAdmin && adminGroups(permissions).find(({ items }) => items.some(isHere));
  if (!group || group.items.length < 2) return null;
  return <nav aria-label={`${group.title} sections`} className="my-6 flex flex-wrap gap-2">
    {group.items.map(item => <Link key={item.id} href={item.href} aria-current={isHere(item) ? 'page' : undefined}
      className={`inline-flex min-h-11 items-center rounded-xl border px-4 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent ${isHere(item) ? 'border-vx-accent text-vx-accent' : 'border-vx-border text-vx-fg'}`}>
      {item.label}
    </Link>)}
  </nav>;
}
