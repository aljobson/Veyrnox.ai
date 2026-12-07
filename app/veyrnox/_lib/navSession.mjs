export const NAV_SESSION_DEADLINE_MS = 2500;

// The display deadline is independent of fetch and navigator.locks. It never
// cancels auth, and session events remain authoritative after the deadline.
export function watchNavSession({ read, subscribe, getRestoreState, onChange, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let active = true, version = 0, timer;
  let current;
  const publish = value => { current = value; onChange(value); };
  const unsubscribe = subscribe(value => {
    if (!active) return;
    version += 1;
    clearTimer(timer);
    publish(value);
  });
  const stored = read();
  if (stored) publish(stored);
  else {
    timer = setTimer(() => { if (active && current === undefined) publish(null); }, NAV_SESSION_DEADLINE_MS);
    const started = version;
    const settled = () => {
      if (!active || version !== started) return;
      clearTimer(timer);
      publish(read() || null);
    };
    // Hydration owns starting the restore; this signal also covers a restore
    // that starts after this observer and finishes without a session event.
    const restore = getRestoreState();
    if (restore.settled) settled();
    else Promise.resolve(restore.promise).then(settled, settled);
  }
  return () => { active = false; clearTimer(timer); unsubscribe(); };
}
