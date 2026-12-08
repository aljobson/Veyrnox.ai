export function ControlSelect({ label, options, value, onChange, disabled, formatOption = option => option }) {
  return <select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
    className="min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3 text-sm text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-40">
    {options.map(option => <option key={option} value={option}>{formatOption(option)}</option>)}
  </select>;
}
