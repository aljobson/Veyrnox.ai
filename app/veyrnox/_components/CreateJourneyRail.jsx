export function CreateJourneyRail({ stages }) {
  const current = stages.find((stage) => stage.status === 'current');

  return (
    <nav aria-label="Creation progress" className="mb-5 border-y border-vx-border py-3">
      <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <p className="font-vx-mono text-[9px] font-bold tracking-[0.14em] text-vx-fg-muted">FROM BRIEF TO NEXT MOVE</p>
        <p className="text-left text-xs text-vx-fg-muted sm:text-right" aria-live="polite">
          <strong className="text-vx-fg">{current?.label}</strong>{current ? ` · ${current.description}` : ''}
        </p>
      </div>
      <ol className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {stages.map((stage, index) => {
          const currentStep = stage.status === 'current';
          const complete = stage.status === 'complete';
          return (
            <li
              key={stage.id}
              aria-current={currentStep ? 'step' : undefined}
              className={`min-w-0 border-t-2 pt-2 ${currentStep ? 'border-vx-accent' : complete ? 'border-vx-fg-muted/55' : 'border-vx-border'}`}
            >
              <span className={`block font-vx-mono text-[9px] font-bold tracking-[0.1em] ${currentStep ? 'text-vx-accent' : complete ? 'text-vx-fg-body' : 'text-vx-fg-faint'}`}>
                {complete ? '✓' : String(index + 1).padStart(2, '0')}
              </span>
              <span className={`mt-1 block text-[10px] font-extrabold leading-4 sm:text-xs ${currentStep || complete ? 'text-vx-fg' : 'text-vx-fg-muted'}`}>{stage.label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
