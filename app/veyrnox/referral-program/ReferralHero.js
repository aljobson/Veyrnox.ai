import Link from 'next/link';
import { REFERRAL_EXAMPLES, REFERRAL_PROGRAM_TERMS, referralReward } from '../../../lib/referralProgram.js';

const primary = 'vx-press inline-flex min-h-13 items-center rounded-full bg-vx-accent px-8 text-base font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover';
const secondary = 'inline-flex min-h-11 items-center text-[15px] font-bold text-vx-fg-body underline decoration-vx-border decoration-2 underline-offset-[6px] hover:text-vx-fg hover:decoration-vx-accent';
const number = (value) => value.toLocaleString('en-GB');

function examples(say) {
  const { months } = REFERRAL_PROGRAM_TERMS;
  const { pack, planMonth } = REFERRAL_EXAMPLES;
  return [
    { pays: say('example.pack', { credits: number(pack) }), gets: pack, earns: referralReward(pack) },
    { pays: say('example.plan', { credits: number(planMonth), months }), gets: planMonth * months, earns: referralReward(planMonth) * months },
  ];
}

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
      <section aria-labelledby="referral-example">
        <h2 id="referral-example" className="text-xl font-black">{say('example.title')}</h2>
        <ul className="mt-5">
          {examples(say).map(({ pays, gets, earns }) => (
            <li key={pays} className="grid gap-4 border-t-2 border-vx-fg py-6 sm:grid-cols-[1.1fr_0.9fr_1.1fr] sm:gap-5">
              <p><span className="block text-sm text-vx-fg-muted">{say('example.pays')}</span><span className="mt-1 block font-bold">{pays}</span></p>
              <p><span className="block text-sm text-vx-fg-muted">{say('example.gets')}</span><span className="mt-1 block tabular-nums">{say('example.credits', { credits: number(gets) })}</span></p>
              <p><span className="block text-sm text-vx-fg-muted">{say('example.earns')}</span><span className="mt-1 block whitespace-nowrap text-2xl font-black tabular-nums text-vx-money lg:text-xl xl:text-2xl">{say('example.credits', { credits: number(earns) })}</span></p>
            </li>
          ))}
        </ul>
        <p className="border-t border-vx-border pt-4 text-sm leading-[1.65] text-vx-fg-muted">{say('example.note')}</p>
      </section>
    </div>
  );
}
