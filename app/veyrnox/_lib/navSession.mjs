export const NAV_SESSION_DEADLINE_MS = 2500;

// The display deadline is independent of fetch and navigator.locks. It never
// cancels auth, and session events remain authoritative after the deadline.
export function watchNavSession({ read, subscribe, getPendingRestore, onChange, setTimer = setTimeout, clearTimer = clearTimeout }) {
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
    // No restore yet: hydration owns starting it, and its session event will
    // still reach us. Keep the neutral display until the independent deadline.
    const pending = getPendingRestore?.();
    if (pending) Promise.resolve(pending).then(settled, settled);
  }
  return () => { active = false; clearTimer(timer); unsubscribe(); };
}
