'use client';
import { useState } from 'react';
import { HIGGSFIELD, packLeft } from '../_lib/leavingHiggsfield';
import { Slider } from './Slider';

const LAST_DAY = HIGGSFIELD.packDays * 2;
const DOTS = Array.from({ length: 100 }, (_, index) => index);

// Each state has its own shape as well as its own colour.
const DOT = {
  left: 'bg-vx-chart-mint',
  ended: 'scale-50 rounded-none bg-vx-chart-fail',
  used: 'border border-vx-field',
};
const dotClass = (state) => `block aspect-square rounded-full motion-safe:transition-[scale,background-color] motion-safe:duration-300 ${DOT[state]}`;

function dotState(index, { left, ended = 0 }) {
  if (index < left) return 'left';
  return index < left + ended ? 'ended' : 'used';
}

function Pack({ name, pack }) {
  const summary = pack.ended ? `${pack.ended}% ended unused` : `${pack.left}% left`;
  return (
    <div>
      <h3 className="font-bold">{name}</h3>
      <div role="img" aria-label={`${name}: ${pack.used}% used, ${summary}`} className="mt-3 grid grid-cols-10 gap-1 sm:gap-1.5">
        {DOTS.map((index) => <span key={index} className={dotClass(dotState(index, pack))} />)}
      </div>
      <p aria-hidden className="mt-3 text-lg font-bold">{summary}</p>
    </div>
  );
}

function outcome({ ours, theirs }) {
  if (theirs.ended && ours.left) return 'Higgsfield ended the credits you had not used. Yours are still here.';
  if (theirs.ended) return 'You finished the pack here. On Higgsfield the rest ended first.';
  if (!ours.left) return 'You used it all in time, so you lose nothing on either side.';
  return 'No difference yet.';
}

export function PackExpiry() {
  const [day, setDay] = useState(120);
  const [perMonth, setPerMonth] = useState(10);
  const result = packLeft(day, perMonth);

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="space-y-5">
        <div>
          <Slider id="pack-day" label="Days since you bought the pack" value={day} max={LAST_DAY} onChange={setDay} />
          <div aria-hidden className="flex justify-between text-sm text-vx-fg-muted"><span>0</span><span>{HIGGSFIELD.packDays}</span><span>{LAST_DAY}</span></div>
        </div>
        <Slider id="pack-use" label="How much of it you use each month" value={perMonth} output={`${perMonth}%`} max={50} step={5} onChange={setPerMonth} />
        <p aria-live="polite" className="min-h-14 text-lg font-semibold">{outcome(result)}</p>
      </div>
      <div>
        <div className="grid grid-cols-2 gap-6 sm:gap-10">
          <Pack name="Veyrnox.ai" pack={result.ours} />
          <Pack name="Higgsfield" pack={result.theirs} />
        </div>
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-vx-fg-muted">
          {[['left', 'Left'], ['used', 'Used'], ['ended', 'Ended unused']].map(([state, label]) => (
            <li key={state} className="flex items-center gap-2"><span aria-hidden className={`w-3 ${dotClass(state)}`} />{label}</li>
          ))}
          <li>Each dot is 1% of the pack.</li>
        </ul>
      </div>
    </div>
  );
}
