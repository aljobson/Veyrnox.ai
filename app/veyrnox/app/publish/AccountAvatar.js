import NetworkLogo from './NetworkLogo';

// A connected account's picture, or its network logo. Network CDNs (LinkedIn, Instagram, TikTok, X, YouTube) are not in
// the img-src policy and their signed links expire, so a picture that fails to load falls back to the logo
// (UAT 22 Dec INFO-9). The policy itself is not widened here.
export function AccountAvatar({ url, network, failed = false, onFailed }) {
  if (url && !failed) {
    return <img loading="lazy" decoding="async" src={url} alt="" className="h-9 w-9 rounded-full shrink-0" onError={() => onFailed?.(url)} />;
  }
  return <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-vx-panel text-vx-fg-muted text-xs font-bold shrink-0">
    <NetworkLogo network={network} />
  </span>;
}
