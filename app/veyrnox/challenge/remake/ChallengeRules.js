import LegalLink from '../../../../components/LegalLink';
import { ENTITY } from '../../../legal/_lib/entity';
import { CREDIT_DAYS, REELS_PER_PERSON, formatDay, lastDay } from '../../../../lib/remakeChallenge.js';
import { rich } from '../../../../lib/i18n/rich';
import { tOr } from '../../../../lib/i18n/translate.mjs';

const link = 'font-bold underline underline-offset-4 hover:text-vx-accent';

export function ChallengeRules({ challenge, say, t }) {
  const rules = {
    'rule.who': undefined,
    'rule.dates': { opens: formatDay(challenge.opensAt), closes: lastDay(challenge.closesAt), claims: lastDay(challenge.claimsCloseAt) },
    'rule.counts': undefined,
    'rule.rewards': { reels: REELS_PER_PERSON },
    'rule.views': undefined,
    'rule.people': undefined,
    'rule.credits': { days: CREDIT_DAYS },
    'rule.yours': undefined,
  };
  return (
    <section aria-labelledby="rules" className="mt-24 max-w-[860px] sm:mt-32">
      <h2 id="rules" className="vx-display text-[34px] sm:text-[44px]">{tOr(t, 'challenge.rules.title', 'Rules')}</h2>
      <dl className="mt-8 border-t border-vx-border">
        {Object.entries(rules).map(([rule, vars]) => (
          <div key={rule} className="grid gap-1 border-b border-vx-border py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
            <dt className="font-bold">{say(`${rule}.name`)}</dt>
            <dd className="leading-[1.65] text-vx-fg-body">{say(`${rule}.text`, vars)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-sm leading-[1.65] text-vx-fg-muted">
        {rich(say('promoter'), {
          company: ENTITY.name,
          office: ENTITY.office,
          terms: <LegalLink element="Link" className={link} href="/legal/terms">{say('promoter.terms')}</LegalLink>,
          aup: <LegalLink element="Link" className={link} href="/legal/aup">{say('promoter.aup')}</LegalLink>,
          email: <a className={link} href={`mailto:${ENTITY.email}`}>{ENTITY.email}</a>,
        })}
      </p>
      <p className="mt-3 text-sm leading-[1.65] text-vx-fg-muted">{tOr(t, 'challenge.release', 'This challenge is not sponsored, endorsed or administered by, or associated with, Instagram or Meta. By entering, you release Instagram and Meta from any responsibility for it.')}</p>
    </section>
  );
}
