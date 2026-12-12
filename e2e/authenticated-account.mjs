export function waitForBrowserSessionRefresh(page, baseURL) {
  const origin = new URL(baseURL).origin;
  return page.waitForResponse(response => {
    const url = new URL(response.url());
    if (url.origin !== origin || url.pathname !== '/api/auth/session') return false;
    const request = response.request();
    if (request.method() !== 'POST') return false;
    try { return request.postDataJSON()?.action === 'refresh'; }
    catch { return false; }
  });
}

export async function assertAuthenticatedAccountRead(page, baseURL) {
  // Ordinary product APIs are deliberately Bearer-only. Refresh through the
  // browser BFF so its same-origin protections run and its rotated HttpOnly
  // cookie remains in this context, then use the returned short-lived token.
  const session = await page.evaluate(async () => {
    const response = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Request': '1' },
      body: JSON.stringify({ action: 'refresh' }),
    });
    const data = await response.json().catch(() => ({}));
    return { status: response.status, accessToken: data.access_token || null };
  });
  if (session.status !== 200 || !session.accessToken) {
    throw new Error(`Authenticated browser session refresh returned ${session.status}`);
  }
  const account = await page.request.get(new URL('/api/v1/account', baseURL).href, {
    headers: { Authorization: `Bearer ${session.accessToken}` },
  });
  if (account.status() !== 200) throw new Error(`Authenticated account read returned ${account.status()}`);
}
