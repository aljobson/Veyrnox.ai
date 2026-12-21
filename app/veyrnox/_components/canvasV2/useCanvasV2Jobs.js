'use client';
import { useEffect, useRef } from 'react';
import { gatewayFetch, notifyBalanceChanged } from '../../_lib/gateway';
import { canvasV2JobState, canvasV2PollDelay } from '../../_lib/canvasV2Run.js';

/**
 * Polls each queued or running node's job with a 2 s → 15 s backoff and writes the result back as media. Polling
 * reads only; it never submits. A reload resumes from the saved job id.
 */
export function useCanvasV2Jobs(nodes, patchNode) {
  const patch = useRef(patchNode);
  const attempts = useRef(new Map());
  useEffect(() => { patch.current = patchNode; }, [patchNode]);
  const pending = nodes.filter(node => ['queued', 'running'].includes(node.run?.state) && node.run.jobId).map(node => `${node.id}:${node.run.jobId}:${node.type}`).join(',');

  useEffect(() => {
    if (!pending) return undefined;
    const timers = [];
    let stopped = false;
    const entries = pending.split(',');
    const active = new Set(entries.map(entry => entry.slice(0, entry.lastIndexOf(':'))));
    for (const key of attempts.current.keys()) if (!active.has(key)) attempts.current.delete(key);
    for (const entry of entries) {
      const [nodeId, jobId, type] = entry.split(':');
      const key = `${nodeId}:${jobId}`;
      let attempt = attempts.current.get(key) || 0;
      const tick = async () => {
        if (stopped) return;
        try {
          const job = await gatewayFetch(`/jobs/${encodeURIComponent(jobId)}`);
          if (stopped) return;
          const state = canvasV2JobState(job);
          if (state === 'done') {
            attempts.current.delete(key);
            patch.current(nodeId, { run: { state: 'done', jobId }, media: { kind: type, jobId } });
            notifyBalanceChanged();
            return;
          }
          if (state === 'failed' || state === 'cancelled') {
            attempts.current.delete(key);
            patch.current(nodeId, { run: { state, jobId, error: job?.error_code || state } });
            notifyBalanceChanged();
            return;
          }
          if (state === 'running') patch.current(nodeId, current => current.run?.state === 'running' ? null : { run: { ...current.run, state: 'running' } });
        } catch { /* keep polling with a longer wait */ }
        attempt += 1;
        attempts.current.set(key, attempt);
        timers.push(setTimeout(tick, canvasV2PollDelay(attempt)));
      };
      timers.push(setTimeout(tick, canvasV2PollDelay(0)));
    }
    return () => { stopped = true; timers.forEach(clearTimeout); };
  }, [pending]);
}
