'use client';
import { useEffect } from 'react';
import { getStoredUserId } from '../../lib/authClient';
import { gatewayFetch } from '../_lib/gateway';
import { settleGenerationResult } from '../_lib/jobHistory';
import { dropMusicWatch, musicResultId, musicWatchPath, musicWatchResults, readMusicWatch } from '../../../lib/musicWatch.mjs';
import { musicResultTarget } from '../_lib/useMusicCelebrations';

const POLL_MS = 6000, MAX_DELAY_MS = 30_000, READS_PER_TICK = 4;

/** The music counterpart of JobWatcher: says when a song or a music video lands, on any page. Silent when signed out. */
export function MusicWatcher() {
  useEffect(() => {
    let stopped = false, busy = false;
    const waits = new Map(); // request id -> { at, delay }: each one is read less often the longer it runs
    async function tick() {
      const owner = getStoredUserId();
      if (stopped || busy || document.hidden || !owner) return;
      busy = true;
      try {
        const due = readMusicWatch(localStorage, owner).filter(row => (waits.get(row.id)?.at ?? 0) <= Date.now());
        for (const row of due.slice(0, READS_PER_TICK)) {
          const delay = waits.get(row.id)?.delay ?? POLL_MS;
          waits.set(row.id, { at: Date.now() + delay, delay: Math.min(MAX_DELAY_MS, delay * 1.25) });
          let answer;
          try { answer = await gatewayFetch(musicWatchPath(row), { promptOnAuth: false }); }
          catch (error) {
            if (error?.status === 404) dropMusicWatch(localStorage, owner, row.id);
            if (error?.status === 429) break;
            continue;
          }
          if (stopped || owner !== getStoredUserId()) return;
          const results = musicWatchResults(row, answer, { resultId: musicResultId, resultTarget: musicResultTarget });
          if (!results) continue;
          for (const result of results) {
            await settleGenerationResult({ job_id: result.id, submitted_at: row.at, name: result.name, target: result.target, non_job: true }, owner);
          }
          // Last, so a failure above is tried again. The shared claim keeps a second read from announcing twice.
          dropMusicWatch(localStorage, owner, row.id);
        }
      } finally { busy = false; }
    }
    const timer = setInterval(() => void tick().catch(() => {}), POLL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, []);
  return null;
}
