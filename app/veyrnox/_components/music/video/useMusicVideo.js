'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch, notifyBalanceChanged } from '../../../_lib/gateway';
import { describeVideo, pollDelay } from '../../../_lib/music/video/view.mjs';

/**
 * One music video, read again while something can still change. The work is on the server: leaving the page stops
 * only the reading. A hidden tab reads nothing until it is looked at again.
 */
export function useMusicVideo(id, { refreshKey } = {}) {
  const [video, setVideo] = useState(null);
  const [error, setError] = useState(null);
  const reload = useRef(() => {});
  useEffect(() => {
    if (!id) return undefined;
    let live = true; let timer; let failures = 0; let reading = false; let seen = null;
    const schedule = (delay) => { window.clearTimeout(timer); if (live && delay !== null) timer = window.setTimeout(read, delay); };
    async function read() {
      if (!live || reading) return;
      if (document.hidden) return;
      reading = true;
      let delay;
      try {
        const next = await gatewayFetch(`/music/videos/${encodeURIComponent(id)}`);
        if (!live) return;
        failures = 0; setError(null); setVideo(next);
        const refunds = `${next.refunded_credits}|${next.status}`;
        if (seen !== null && seen !== refunds) notifyBalanceChanged();
        seen = refunds;
        delay = pollDelay({ live: describeVideo(next).live, ageMs: Date.now() - Date.parse(next.created_at) });
      } catch (reason) {
        if (!live) return;
        setError(reason); failures += 1;
        delay = [401, 403, 404].includes(reason?.status) ? null : pollDelay({ live: true, failures, retryAfter: reason?.retryAfter });
      } finally { reading = false; }
      schedule(delay);
    }
    const look = () => { if (!document.hidden) void read(); };
    reload.current = () => { window.clearTimeout(timer); return read(); };
    schedule(0);
    document.addEventListener('visibilitychange', look);
    return () => { live = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', look); };
  }, [id, refreshKey]);
  return { video, error, reload: useCallback(() => reload.current(), []) };
}
