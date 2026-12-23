import { appRuntimeFlag, appRuntimeText } from './appRuntime.js';

// The App Store page with the review form open. Null until the appStoreId setting holds the number of a store page that is
// live, so without a listing no link is drawn anywhere.
export function appStoreReviewUrl(env = process.env) {
  const id = appRuntimeText('appStoreId', env);
  return /^[1-9]\d{5,14}$/.test(id ?? '') ? `https://apps.apple.com/app/id${id}?action=write-review` : null;
}

/** The rating request after a Win. It also needs its own switch, the appRatingPrompt runtime key, to be exactly true. */
export const ratingPromptUrl = (env = process.env) => (appRuntimeFlag('appRatingPrompt', env) ? appStoreReviewUrl(env) : null);
