// Compare all unchanged markup against the older snapshots while allowing only the frozen work order's layout changes.
export function previousTemplateSurfaceLayout(html) {
  return previousLabelStyle(html)
    .replace(/<div class="col-span-2 min-w-0"><dt class="text-vx-fg-muted">(Direct clip|presets.use.clip)<\/dt>/g,
      '<div><dt class="text-vx-fg-muted">$1</dt>')
    .replace(/(<select aria-label="(?:Direct clip length|presets.use.clipLength)"[^>]*class="[^"]*)min-h-11 w-full min-w-0/g,
      '$1min-h-11 max-w-full')
    .replace(/<div class="mt-8"><ol class="mb-5 list-decimal space-y-2 ps-5 text-sm text-vx-fg-body">(.*?)<\/ol><dl/g,
      '<ol class="mt-5 list-decimal space-y-2 ps-5 text-sm text-vx-fg-body">$1</ol><div class="mt-8"><dl');
}

// Section labels lost the mono, wide-spaced style. Put the old classes back so the
// frozen markup still proves that nothing else on the page moved.
export function previousLabelStyle(html) {
  const old = 'font-vx-mono text-[11px] tracking-[0.12em] text-vx-fg-muted';
  return html
    // The photo button is 48px high now.
    .replace('vx-press relative inline-flex min-h-12 shrink-0', 'vx-press relative inline-flex min-h-11 shrink-0')
    .replace('<h2 class="mt-8 text-sm font-semibold text-vx-fg-muted">', `<h2 class="mt-8 ${old}">`)
    .replace('<p class="text-sm font-semibold text-vx-fg-muted">', `<p class="${old}">`);
}

// For the frozen 2026 hashes: the shared tile chip too, plus the two labels the
// English catalogue used to type in capitals.
export function previousLabelText(html) {
  return previousLabelStyle(html)
    .replaceAll('Exact community prompt', 'EXACT COMMUNITY PROMPT')
    .replace(' · new</p>', ' · NEW</p>')
    .replaceAll('py-1 text-xs font-semibold text-white', 'py-1 text-[10px] font-semibold tracking-wide text-white');
}
