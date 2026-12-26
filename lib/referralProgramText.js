import { tOr } from './i18n/translate.mjs';
import { referralProgramCopy } from './i18n/messages/referral/en.mjs';

/** The page's words: a catalog's "referralProgram.*" entry where a language has one, the English source otherwise. */
export function referralProgramText(t) {
  return (key, vars) => tOr(t, `referralProgram.${key}`, referralProgramCopy[key], vars);
}
