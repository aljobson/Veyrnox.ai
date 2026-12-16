const WEBPACK_HMR_ASSET_RE = /^\/_next\/static\/webpack\/[A-Za-z0-9._-]+\.hot-update\.(?:json|js)$/;

export function resolveExpectedOrigin(baseURL, fallbackOrigin) {
  for (const candidate of [baseURL, fallbackOrigin]) {
    if (typeof candidate !== 'string' || !candidate) continue;
    try {
      return new URL(candidate).origin;
    } catch {
      // Fall through to fallbackOrigin.
    }
  }
  return '';
}

export function isBenignMusicAssetPath(pathname) {
  return pathname === '/icon.svg'
    || pathname === '/favicon.ico'
    || pathname === '/_next/webpack-hmr'
    || WEBPACK_HMR_ASSET_RE.test(pathname);
}

export function isBenignMusicAbort(request, options = {}) {
  if (!request || typeof request.url !== 'function' || typeof request.method !== 'function') return false;
  if (request.failure?.()?.errorText !== 'net::ERR_ABORTED') return false;

  const method = request.method();
  if (method !== 'GET' && method !== 'HEAD') return false;

  const { expectedOrigin, isNavigating = false, isTearingDown = false } = options;
  if (typeof expectedOrigin !== 'string' || !expectedOrigin) return false;

  let expected;
  let actual;
  try {
    expected = new URL(expectedOrigin);
    actual = new URL(request.url());
  } catch {
    return false;
  }

  // Exact origin match: scheme + host + port must equal the active test server origin.
  if (actual.origin !== expected.origin) return false;

  // Never hide a failed navigation request unless the page is explicitly tearing down.
  if (request.isNavigationRequest?.() && !isTearingDown) return false;

  // Documented benign dev/chrome resources (favicon/icon and Next.js webpack HMR updates).
  if (isBenignMusicAssetPath(actual.pathname)) return true;

  // Explicit navigation or page-teardown cancellation only; stationary-page aborts fail.
  return Boolean(isNavigating || isTearingDown);
}

function isMainFrameRequest(page, request) {
  try {
    if (typeof request.frame !== 'function' || typeof page.mainFrame !== 'function') return false;
    return request.frame() === page.mainFrame();
  } catch {
    return false;
  }
}

export function createMusicAbortGuard(page, expectedOrigin) {
  let isNavigating = false;
  let isTearingDown = false;

  page.on('request', (request) => {
    if (request.isNavigationRequest?.() && isMainFrameRequest(page, request)) {
      isNavigating = true;
    }
  });
  page.on('domcontentloaded', () => {
    isNavigating = false;
  });
  page.on('requestfailed', (request) => {
    if (request.isNavigationRequest?.() && isMainFrameRequest(page, request)) {
      isNavigating = false;
    }
  });
  page.on('close', () => {
    isTearingDown = true;
  });

  return {
    isBenignAbort(request) {
      return isBenignMusicAbort(request, { expectedOrigin, isNavigating, isTearingDown });
    },
    markTeardown() {
      isTearingDown = true;
    },
  };
}
