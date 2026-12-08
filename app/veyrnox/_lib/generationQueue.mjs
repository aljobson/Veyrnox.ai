// One persistent card at a time. The owner dismisses or acts; there is deliberately no timed hide.
export function createGenerationQueue({ show }) {
  const waiting = [], seen = new Set();
  let active = null;
  const paint = () => show(active ? { ...active, more: waiting.length } : null);
  function next() {
    active = waiting.shift() ?? null;
    paint();
  }
  return {
    push(item) {
      if (!item?.job_id || seen.has(item.job_id)) return;
      seen.add(item.job_id);
      if (seen.size > 200) seen.delete(seen.values().next().value);
      waiting.push(item);
      if (!active) next(); else paint();
    },
    dismiss() { if (active) next(); },
    clear() { waiting.length = 0; seen.clear(); active = null; show(null); },
  };
}
