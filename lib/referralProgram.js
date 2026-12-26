// ADR-0411: the public page for the referral programme. The rewards themselves follow the database switch (set_referral_program); this only
// says whether the site advertises them, so turn the database on first and this off first. Both start off.
import { appRuntimeFlag } from './appRuntime.js';
import { referralsEnabled } from './referrals.js';

export const REFERRAL_PROGRAM_PATH = '/referral-program';
export const REFERRAL_PROGRAM_TERMS = Object.freeze({ percent: 15, months: 12, holdDays: 14, friends: 20, monthlyCredits: 13400 });

export const referralProgramOpen = (env = process.env) => referralsEnabled(env) && appRuntimeFlag('referralProgram', env);

/** Credits a referrer earns on a payment that brought a friend this many. Rounded down, as the database does. */
export const referralReward = (credits) => Math.floor((credits * REFERRAL_PROGRAM_TERMS.percent) / 100);

/** Worked examples on the page: arithmetic on two sizes we sell, not a forecast. */
export const REFERRAL_EXAMPLES = Object.freeze({ pack: 2620, planMonth: 2000 });
