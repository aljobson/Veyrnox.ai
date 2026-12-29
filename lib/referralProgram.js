// ADR-0411: the public page for the referral programme. The rewards themselves follow the database switch (set_referral_program); this only
// says whether the site advertises them, so turn the database on first and this off first.
import { appRuntimeFlag } from './appRuntime.js';
import { referralsEnabled } from './referrals.js';

export const REFERRAL_PROGRAM_PATH = '/referral-program';
export const REFERRAL_PROGRAM_TERMS = Object.freeze({
  steps: [{ friends: 1, percent: 5 }, { friends: 3, percent: 10 }, { friends: 10, percent: 15 }],
  months: 12, holdDays: 14, friends: 20, monthlyCredits: 13400,
});

export const referralProgramOpen = (env = process.env) => referralsEnabled(env) && appRuntimeFlag('referralProgram', env);

/** Credits a referrer earns on a payment that brought a friend this many. Rounded down, as the database does. */
export const referralReward = (credits, percent) => Math.floor((credits * percent) / 100);

/** The live terms from the database, or null while the programme is off or the answer is unusable. Without `steps` the share is flat. */
export function liveReferralTerms(value) {
  if (!Number.isInteger(value?.percent) || !Number.isInteger(value?.months)) return null;
  const terms = { percent: value.percent, months: value.months };
  const { steps, paying } = value;
  const climbs = Array.isArray(steps) && steps.length > 0 && steps.every((s) => Number.isInteger(s?.friends) && Number.isInteger(s?.percent));
  if (!climbs || !Number.isInteger(paying) || paying < 0) return terms;
  return { ...terms, steps: steps.map(({ friends, percent }) => ({ friends, percent })), paying };
}

/** Worked examples on the page: arithmetic on two sizes we sell, not a forecast. */
export const REFERRAL_EXAMPLES = Object.freeze({ pack: 2620, planMonth: 2000 });
