'use client';
import { useI18n } from '../../../../components/I18nProvider';

export function BalanceChip({ balance }) {
  const { t } = useI18n();
  return <span className="shrink-0 rounded-xl border border-vx-border bg-vx-panel px-3 py-2 font-vx-mono text-xs text-vx-money" aria-label={t('create.oneScreen.balance', { balance: balance ?? '—' })}>{balance ?? '—'} cr</span>;
}

export function CreateShell({ title, modes, balance, children, results, headingRef }) {
  return <div className="mx-auto w-full max-w-7xl px-4 pb-8 pt-4 sm:px-8 sm:pt-6">
    <header className="mb-4 flex flex-wrap items-center gap-3">
      <h1 ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 font-vx text-xl font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-vx-accent sm:text-3xl">{title}</h1>
      {modes}<BalanceChip balance={balance} />
    </header>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-3">{children}</div>
      {results && <aside className="max-h-40 min-w-0 overflow-auto lg:max-h-none">{results}</aside>}
    </div>
  </div>;
}
