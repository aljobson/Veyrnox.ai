import Link from 'next/link';
import { REFERRAL_PROGRAM_TERMS } from '../../../lib/referralProgram.js';

const primary = 'vx-press inline-flex min-h-13 items-center rounded-full bg-vx-accent px-8 text-base font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover';
const secondary = 'inline-flex min-h-11 items-center text-[15px] font-bold text-vx-fg-body underline decoration-vx-border decoration-2 underline-offset-[6px] hover:text-vx-fg hover:decoration-vx-accent';
// One riser per step, each taller than the last.
const RISERS = ['pt-6 sm:min-h-[150px]', 'pt-6 sm:min-h-[230px]', 'pt-6 sm:min-h-[310px]'];

export function ReferralHero({ say, t }) {
  return (
    <div className="grid items-end gap-14 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
      <div>
        <h1 className="vx-display vx-title-detail max-w-[13ch]">{t('referralProgram.title')}</h1>
        <p className="mt-6 max-w-[46ch] text-lg leading-[1.6] text-vx-fg-body">{t('referralProgram.lead')}</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
          <Link href="/app/account#refer" className={primary}>{say('action.link')}</Link>
          <Link href="/pricing" className={secondary}>{say('action.pricing')}</Link>
        </div>
      </div>
      <section aria-labelledby="referral-climb">
        <h2 id="referral-climb" className="text-xl font-black">{t('referralProgram.climb.title')}</h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3 sm:items-end">
          {REFERRAL_PROGRAM_TERMS.steps.map(({ friends, percent }, index) => (
            <li key={friends} className={`rounded-2xl border border-vx-border bg-vx-panel px-5 pb-5 ${RISERS[index]}`}>
              <span className="block text-4xl font-black tabular-nums text-vx-money">{percent}%</span>
              <span className="mt-2 block leading-[1.45] text-vx-fg-body">{friends === 1 ? say('climb.first') : say('climb.later', { friends })}</span>
            </li>
          ))}
        </ol>
        <p className="mt-5 text-sm leading-[1.65] text-vx-fg-muted">{say('climb.note')}</p>
      </section>
    </div>
  );
}
