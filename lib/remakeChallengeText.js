import { tOr } from './i18n/translate.mjs';
import { remakeChallengeCopy } from './i18n/messages/challenge/en.mjs';

/** The challenge page's words: a catalog's "challenge.*" entry where a language has one, the English source otherwise. */
export function remakeChallengeText(t) {
  return (key, vars) => tOr(t, `challenge.${key}`, remakeChallengeCopy[key], vars);
}
