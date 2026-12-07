// Leave room for the ellipsis and keep whole words whenever one fits.
export function shortJobLabel(value, limit) {
  if (typeof value !== 'string' || value.length <= limit) return value;
  let kept = value.slice(0, limit - 1);
  if (!/\s/u.test(value[limit - 1])) {
    const boundary = kept.search(/\s+\S*$/u);
    if (boundary > 0) kept = kept.slice(0, boundary);
  }
  return `${kept.trimEnd()}…`;
}

// Older browser labels and SQL labels were sliced without a truncation marker.
export function legacyJobLabel(value, limit) {
  return typeof value === 'string' && value.length === limit && !value.endsWith('…')
    ? shortJobLabel(`${value}…`, limit) : value;
}
