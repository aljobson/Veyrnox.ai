'use client';
import Link from 'next/link';
import { Icon } from '../Icon';

export function BalanceChip({ balance, locale = 'en-US', label }) {
  const number = balance == null ? '—' : new Intl.NumberFormat(locale).format(balance);
  const idx = typeof label === 'string' ? label.indexOf(number) : -1;
  const suffix = idx >= 0 ? label.slice(idx + number.length) : ' cr';
  return <Link href="/app/credits" data-testid="app-credit-balance" aria-label={label} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-vx-border bg-vx-panel px-3 text-xs focus-visible:outline-2 focus-visible:outline-vx-accent">
    <Icon name="coins" size={20} />
    <span><span className="font-vx-mono text-vx-money vx-num">{number}</span>{suffix}</span>
  </Link>;
}
