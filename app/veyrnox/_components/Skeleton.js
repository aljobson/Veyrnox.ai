// Placeholders shaped like the content they stand in for (docs: one skeleton,
// one swap, no layout jump). The sweep is `vx-shimmer`, which the reduced-motion
// rule in app/globals.css switches off. `label` is what a screen reader hears.
export function Skeleton({ label, className, children }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function Bone({ className = '' }) {
  return <div className={`vx-shimmer bg-vx-panel ${className}`} />;
}

export function Bones({ count, className, itemClassName }) {
  return (
    <div className={className}>
      {Array.from({ length: count }, (_, i) => <Bone key={i} className={itemClassName} />)}
    </div>
  );
}
