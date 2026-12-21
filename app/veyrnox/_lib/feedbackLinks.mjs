// "Rate the app" and "Request a feature" in the signed-in menus.
//
// The public feature board. Never the dashboard address: that one is the owner's.
export const FEATURE_BOARD = 'https://veyrnoxai.featurebase.app';

// Only a real store listing counts. Nothing is derived from an app id: with no
// configured listing, "Rate the app" is not shown at all.
const STORE_HOSTS = new Set(['apps.apple.com', 'play.google.com']);

export function storeListingUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && STORE_HOSTS.has(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

// Literal reference, so Next inlines it into the client bundle at build time.
const CONFIGURED_STORE_LISTING = storeListingUrl(process.env.NEXT_PUBLIC_APP_STORE_URL);

// The ordered menu entries, each opening in a new tab.
export function feedbackLinks(storeUrl = CONFIGURED_STORE_LISTING) {
  const store = storeListingUrl(storeUrl);
  return [
    ...(store ? [{ key: 'rate', href: store }] : []),
    { key: 'feature', href: FEATURE_BOARD },
  ];
}
