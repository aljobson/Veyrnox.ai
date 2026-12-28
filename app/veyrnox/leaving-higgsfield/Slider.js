/** A labelled range input with its value beside the label. */
export function Slider({ id, label, detail, value, output = value, onChange, ...range }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <label htmlFor={id} className="font-semibold">
          {label}
          {detail && <span className="block text-sm font-normal text-vx-fg-muted">{detail}</span>}
        </label>
        <output htmlFor={id} aria-live="off" className="shrink-0 font-vx-mono vx-num text-xl font-bold">{output}</output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        {...range}
        value={value}
        aria-valuetext={String(output)}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 block min-h-11 w-full cursor-pointer accent-vx-accent"
      />
    </div>
  );
}
