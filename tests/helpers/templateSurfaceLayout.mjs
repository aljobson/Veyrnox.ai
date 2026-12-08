// Compare all unchanged markup against the older snapshots while allowing only the frozen work order's layout changes.
export function previousTemplateSurfaceLayout(html) {
  return html
    .replace(/<div class="col-span-2 min-w-0"><dt class="text-vx-fg-muted">(Direct clip|presets.use.clip)<\/dt>/g,
      '<div><dt class="text-vx-fg-muted">$1</dt>')
    .replace(/(<select aria-label="(?:Direct clip length|presets.use.clipLength)"[^>]*class="[^"]*)min-h-11 w-full min-w-0/g,
      '$1min-h-11 max-w-full')
    .replace(/<div class="mt-8"><ol class="mb-5 list-decimal space-y-2 ps-5 text-sm text-vx-fg-body">(.*?)<\/ol><dl/g,
      '<ol class="mt-5 list-decimal space-y-2 ps-5 text-sm text-vx-fg-body">$1</ol><div class="mt-8"><dl');
}
