'use client';
import { useState } from 'react';
import { PERIODS, WORK, compareCosts, formatCents, formatNumber } from '../_lib/leavingHiggsfield';
import { Slider } from './Slider';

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

const periodLabel = (months) => ({ 1: '1 month', 12: '1 year' })[months] || `${months} months`;

function costRows({ ours, theirs }, months) {
  if (!ours) return [{ name: 'Veyrnox.ai', cents: 0, note: 'Nothing to pay' }, { name: 'Higgsfield', cents: 0, note: 'If you have no plan', theirs: true }];
  const { plan } = theirs;
  const rows = [
    { name: 'Veyrnox.ai', cents: ours.cents, note: `${ours.packs === 1 ? 'One pack' : `${ours.packs} packs`}, with ${formatNumber(ours.left)} credits left over` },
    { name: 'Higgsfield', cents: theirs.cents, note: `${plan.name}, paid monthly`, theirs: true },
  ];
  // A yearly plan is paid in full up front, so it is only a fair bar over a year.
  if (months === 12 && plan.yearlyPerMonth < plan.monthly) rows.push({ name: 'Higgsfield', cents: theirs.yearlyCents, note: `${plan.name}, paid yearly up front`, theirs: true });
  return rows;
}

function CostBar({ row, most }) {
  return (
    <li>
      <p><span className="font-bold">{row.name}</span> <span className="text-sm text-vx-fg-muted">{row.note}</span></p>
      <div className="mt-2 flex items-center gap-3">
        {/* The bar shares its row with the amount, so the longest one still leaves the amount room. */}
        <div className="flex-1 border-s border-vx-field">
          <div className={`h-6 rounded-e-sm motion-safe:transition-[width] motion-safe:duration-300 ${row.theirs ? 'bg-vx-chart-sky' : 'bg-vx-chart-mint'}`} style={{ width: `${most ? (row.cents / most) * 100 : 0}%` }} />
        </div>
        <p className="w-28 shrink-0 text-end font-vx-mono vx-num text-xl font-bold text-vx-money sm:w-36 sm:text-2xl">{formatCents(row.cents)}</p>
      </div>
    </li>
  );
}

/** `credits` (by WORK key) and `packs` are our live prices, read by the page. */
export function CostCalculator({ credits, packs }) {
  const [amounts, setAmounts] = useState(() => Object.fromEntries(WORK.map((item) => [item.key, item.start])));
  const [months, setMonths] = useState(3);
  const result = compareCosts(amounts, credits, packs, months);
  const rows = costRows(result, months);
  const most = Math.max(...rows.map((row) => row.cents));

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="space-y-4">
        {WORK.map((item) => (
          <Slider
            key={item.key}
            id={`work-${item.key}`}
            label={item.label}
            detail={item.detail}
            value={amounts[item.key]}
            max={item.max}
            step={item.step}
            onChange={(value) => setAmounts({ ...amounts, [item.key]: value })}
          />
        ))}
      </div>
      <div>
        <fieldset>
          <legend className="font-semibold">What it costs over</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {PERIODS.map((period) => (
              <label key={period} className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-vx-field px-4 font-semibold has-checked:border-vx-accent has-checked:bg-vx-accent has-checked:text-vx-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-vx-accent">
                <input type="radio" name="period" value={period} checked={months === period} onChange={() => setMonths(period)} className="sr-only" />
                {periodLabel(period)}
              </label>
            ))}
          </div>
        </fieldset>
        <ul className="mt-7 space-y-5">
          {rows.map((row) => <CostBar key={row.note} row={row} most={most} />)}
        </ul>
        <p aria-live="polite" className="mt-6 min-h-14 text-lg font-semibold">
          {verdictText(result)}
          {result.ours && <span className="sr-only"> Over {periodLabel(months)}: Veyrnox.ai {formatCents(result.ours.cents)}, Higgsfield {formatCents(result.theirs.cents)}.</span>}
        </p>
        <a href="#sources" className="mt-2 inline-flex min-h-11 items-center text-sm text-vx-fg-muted underline underline-offset-4 hover:text-vx-fg">How we worked this out</a>
      </div>
    </div>
  );
}
