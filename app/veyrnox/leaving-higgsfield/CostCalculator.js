'use client';
import { useState } from 'react';
import { WORK, compareCosts, formatCents, formatNumber } from '../_lib/leavingHiggsfield';

function verdictText({ verdict, theirs }) {
  if (verdict === 'nothing') return 'Move a slider to compare.';
  if (verdict === 'theirs') return 'Higgsfield costs less for this much work.';
  const { plan } = theirs;
  if (verdict === 'ours-monthly') {
    return `Veyrnox.ai costs less month to month. Higgsfield works out lower if you pay ${formatCents(plan.yearlyPerMonth * 1200)} up front for a year.`;
  }
  return plan.yearlyPerMonth < plan.monthly
    ? `Veyrnox.ai costs less, even against Higgsfield’s yearly price of ${formatCents(plan.yearlyPerMonth * 100)} a month.`
    : 'Veyrnox.ai costs less for this much work.';
}

function Total({ label, cents, note, className = '' }) {
  return (
    <div className={`py-4 ${className}`}>
      <p className="text-sm text-vx-fg-muted">{label}</p>
      <p className="mt-1 font-vx-mono vx-num text-3xl font-bold text-vx-money sm:text-4xl">{formatCents(cents)}</p>
      <p className="mt-1 text-sm text-vx-fg-muted">{note}</p>
    </div>
  );
}

/** `credits` (by WORK key) and `packs` are our live prices, read by the page. */
export function CostCalculator({ credits, packs }) {
  const [amounts, setAmounts] = useState(() => Object.fromEntries(WORK.map((item) => [item.key, item.start])));
  const result = compareCosts(amounts, credits, packs);
  const { ours, theirs } = result;

  return (
    <section aria-labelledby="calculator" className="rounded-2xl border border-vx-border bg-vx-panel p-5 sm:p-7">
      <h2 id="calculator" className="text-2xl font-black">What do you make in a month?</h2>
      <div className="mt-5 space-y-3">
        {WORK.map((item) => (
          <div key={item.key}>
            <div className="flex items-start justify-between gap-4">
              <label htmlFor={`work-${item.key}`} className="font-semibold">
                {item.label}
                <span className="block text-sm font-normal text-vx-fg-muted">{item.detail}</span>
              </label>
              <output htmlFor={`work-${item.key}`} aria-live="off" className="font-vx-mono vx-num text-xl font-bold">{amounts[item.key]}</output>
            </div>
            <input
              id={`work-${item.key}`}
              type="range"
              min={0}
              max={item.max}
              step={item.step}
              value={amounts[item.key]}
              onChange={(event) => setAmounts({ ...amounts, [item.key]: Number(event.target.value) })}
              className="mt-1 block min-h-11 w-full cursor-pointer accent-vx-accent"
            />
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 border-y border-vx-border">
        <Total
          label="Veyrnox.ai, three months"
          cents={ours?.cents ?? 0}
          note={ours ? `${ours.packs === 1 ? 'One pack' : `${ours.packs} packs`}, with ${formatNumber(ours.left)} credits left over` : 'Nothing to pay'}
          className="pe-4"
        />
        <Total
          label="Higgsfield, three months"
          cents={theirs?.cents ?? 0}
          note={theirs ? `${theirs.plan.name}, paid monthly` : 'If you have no plan'}
          className="border-s border-vx-border ps-4 sm:ps-6"
        />
      </div>
      <p aria-live="polite" className="mt-4 min-h-12 font-semibold">
        {verdictText(result)}
        {ours && <span className="sr-only"> Veyrnox.ai {formatCents(ours.cents)}, Higgsfield {formatCents(theirs.cents)}.</span>}
      </p>
      <a href="#sources" className="mt-2 inline-flex min-h-11 items-center text-sm text-vx-fg-muted underline underline-offset-4 hover:text-vx-fg">How we worked this out</a>
    </section>
  );
}
