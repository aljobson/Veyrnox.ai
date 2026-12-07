'use client';
import { Main } from '../Main';
import { BalanceChip } from './BalanceChip';

export function CreateShell({ title, switcher, balance, locale, balanceLabel, form, results, inert, ...props }) {
  return <Main inert={inert} aria-busy={props['aria-busy']} className="mx-auto max-w-[1500px] px-4 pb-8 pt-4 sm:px-8">
    <header className="mb-4 flex flex-wrap items-center gap-4">
      <h1 className="me-auto text-2xl font-bold tracking-tight sm:me-0">{title}</h1>
      <div className="order-last w-full min-w-0 overflow-x-auto sm:order-none sm:w-auto sm:flex-1">{switcher}</div>
      <BalanceChip balance={balance} locale={locale} label={balanceLabel} />
    </header>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
      <div className="min-w-0">{form}</div>
      <div className="min-w-0">{results}</div>
    </div>
  </Main>;
}
