import LegalLink from '../../../components/LegalLink';
import { REFERRAL_PROGRAM_TERMS } from '../../../lib/referralProgram.js';
import { rich } from '../../../lib/i18n/rich';

const RULES = ['rule.share', 'rule.counts', 'rule.not', 'rule.credits', 'rule.limits', 'rule.refunds', 'rule.new', 'rule.privacy', 'rule.tell'];

export function ReferralTerms({ say, t }) {
  const vars = {
    months: REFERRAL_PROGRAM_TERMS.months,
    friends: REFERRAL_PROGRAM_TERMS.friends,
    credits: REFERRAL_PROGRAM_TERMS.monthlyCredits.toLocaleString('en-GB'),
  };
  return (
    <section aria-labelledby="details" className="mt-24 max-w-[860px] sm:mt-32">
      <h2 id="details" className="vx-display text-[34px] sm:text-[44px]">{t('referralProgram.terms.title')}</h2>
      <dl className="mt-8 border-t border-vx-border">
        {RULES.map((rule) => (
          <div key={rule} className="grid gap-1 border-b border-vx-border py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
            <dt className="font-bold">{say(`${rule}.name`)}</dt>
            <dd className="leading-[1.65] text-vx-fg-body">{say(`${rule}.text`, vars)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-sm leading-[1.65] text-vx-fg-muted">
        {rich(say('legal'), { terms: <LegalLink element="Link" className="font-bold underline underline-offset-4 hover:text-vx-accent" href="/legal/terms">{say('legal.terms')}</LegalLink> })}
      </p>
    </section>
  );
}
