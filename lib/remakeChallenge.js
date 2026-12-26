// The Remake Challenge (ADR-0408): remake a template with yourself in it, post it as an Instagram Reel, and claim credits
// for the views it reaches. The "remakeChallenge" key of APP_RUNTIME_FLAGS holds the three things the owner decides:
//   { "handle": "<Instagram account>", "starts": "YYYY-MM-DD", "ends": "YYYY-MM-DD" }
// Without all three the page answers not-found and nothing links to it.
import { appRuntimeObject } from './appRuntime.js';

export const REMAKE_CHALLENGE_PATH = '/challenge/remake';
export const CLAIM_DAYS = 14;
export const CREDIT_DAYS = 14;
export const REELS_PER_PERSON = 3;

// Smallest first. A Reel earns the highest step it reached, once, not the sum of the steps.
export const VIEW_REWARDS = Object.freeze([
  Object.freeze({ views: 10_000, credits: 400 }),
  Object.freeze({ views: 50_000, credits: 1_000 }),
  Object.freeze({ views: 250_000, credits: 3_000 }),
  Object.freeze({ views: 1_000_000, credits: 8_000 }),
]);

const DAY_MS = 86_400_000;
const HANDLE = /^(?!.*\.\.)[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/;
// The sibling company's accounts must never appear on this site (scripts/check-hard-wall.sh reads code, not settings).
const OTHER_COMPANY = /wallet/;

function dayStart(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  // Rejects 2027-02-30, which some engines roll over to March.
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? time : null;
}

/** The challenge as configured, or null when any part is missing or wrong. Days are whole days in UTC, both ends included. */
export function remakeChallenge(env = process.env) {
  const raw = appRuntimeObject('remakeChallenge', env);
  if (!raw) return null;
  const { handle } = raw;
  const starts = dayStart(raw.starts);
  const ends = dayStart(raw.ends);
  if (typeof handle !== 'string' || !HANDLE.test(handle) || OTHER_COMPANY.test(handle)) return null;
  if (starts === null || ends === null || ends < starts) return null;
  const closesAt = ends + DAY_MS;
  return Object.freeze({
    handle,
    opensAt: starts,
    closesAt,
    claimsCloseAt: closesAt + CLAIM_DAYS * DAY_MS,
    profileUrl: `https://www.instagram.com/${handle}/`,
    messageUrl: `https://ig.me/m/${handle}`,
  });
}

/** 'upcoming' | 'open' | 'claiming' | 'over'. Each closing time belongs to the phase after it. */
export function remakeChallengePhase(challenge, now = Date.now()) {
  if (now < challenge.opensAt) return 'upcoming';
  if (now < challenge.closesAt) return 'open';
  return now < challenge.claimsCloseAt ? 'claiming' : 'over';
}

/** Whether the footer and sitemap should name the page: it is set, and claims have not closed. */
export function remakeChallengeListed(env = process.env, now = Date.now()) {
  const challenge = remakeChallenge(env);
  return challenge !== null && remakeChallengePhase(challenge, now) !== 'over';
}

/** The last whole day before a closing time, for example "31 January 2027". */
export function lastDay(closingTime) {
  return formatDay(closingTime - DAY_MS);
}

export function formatDay(time) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(time);
}
