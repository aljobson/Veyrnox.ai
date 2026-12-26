import { REFERRAL_PROGRAM_TERMS } from '../../../lib/referralProgram.js';

const STEPS = ['step1', 'step2', 'step3'];

export function ReferralSteps({ say, t }) {
  return (
    <section aria-labelledby="how-it-works" className="mt-24 sm:mt-32">
      <h2 id="how-it-works" className="vx-display text-[34px] sm:text-[44px]">{t('referralProgram.steps.title')}</h2>
      <ol className="mt-8 grid gap-10 lg:grid-cols-3 lg:gap-8">
        {STEPS.map((step) => (
          <li key={step} className="border-t-2 border-vx-fg pt-5">
            <h3 className="text-xl font-black">{say(`${step}.title`)}</h3>
            <p className="mt-3 leading-[1.65] text-vx-fg-body">{say(`${step}.body`, { days: REFERRAL_PROGRAM_TERMS.holdDays })}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
