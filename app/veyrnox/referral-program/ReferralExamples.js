import { REFERRAL_EXAMPLES, REFERRAL_PROGRAM_TERMS, referralReward } from '../../../lib/referralProgram.js';

const number = (value) => value.toLocaleString('en-GB');

function examples(say) {
  const { months } = REFERRAL_PROGRAM_TERMS;
  const { pack, planMonth } = REFERRAL_EXAMPLES;
  return [
    { pays: say('example.pack', { credits: number(pack) }), earns: (percent) => referralReward(pack, percent) },
    { pays: say('example.plan', { credits: number(planMonth), months }), earns: (percent) => referralReward(planMonth, percent) * months },
  ];
}

export function ReferralExamples({ say }) {
  const { steps } = REFERRAL_PROGRAM_TERMS;
  return (
    <section aria-labelledby="referral-example" className="mt-24 sm:mt-32">
      <h2 id="referral-example" className="vx-display text-[34px] sm:text-[44px]">{say('example.title')}</h2>
      <ul className="mt-8">
        {examples(say).map(({ pays, earns }) => (
          <li key={pays} className="grid gap-5 border-t-2 border-vx-fg py-6 lg:grid-cols-[1.2fr_2fr] lg:gap-8">
            <p><span className="block text-sm text-vx-fg-muted">{say('example.pays')}</span><span className="mt-1 block font-bold">{pays}</span></p>
            <dl className="grid gap-4 sm:grid-cols-3">
              {steps.map(({ percent }) => (
                <div key={percent}>
                  <dt className="text-sm text-vx-fg-muted">{say('example.share', { percent })}</dt>
                  <dd className="mt-1 text-xl font-black tabular-nums text-vx-money">{say('example.credits', { credits: number(earns(percent)) })}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p className="border-t border-vx-border pt-4 text-sm leading-[1.65] text-vx-fg-muted">{say('example.note')}</p>
    </section>
  );
}
