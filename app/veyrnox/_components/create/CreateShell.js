'use client';
import { Main } from '../Main';
import { BalanceChip } from './BalanceChip';

export function CreateShell({ title, subtitle, switcher, progress, balance, locale, balanceLabel, form, results, inert, stacked = false, ...props }) {
  return <Main inert={inert} aria-busy={props['aria-busy']} className="mx-auto max-w-[1500px] px-4 pb-8 pt-4 sm:px-8">
    <header className="mb-4 flex flex-wrap items-center gap-4">
      <div className="me-auto min-w-0 max-w-48 sm:me-0 sm:max-w-56"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{subtitle && <p className="truncate text-xs text-vx-fg-muted" title={subtitle}>{subtitle}</p>}</div>
      <div className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">{switcher}</div>
      <BalanceChip balance={balance} locale={locale} label={balanceLabel} />
    </header>
    {progress}
    <div className={stacked ? 'mx-auto grid max-w-3xl gap-8' : 'grid items-start gap-6 lg:grid-cols-[minmax(0,560px)_minmax(18rem,1fr)]'}>
      <div className="min-w-0">{form}</div>
      <div className="min-w-0">{results}</div>
    </div>
  </Main>;
}
