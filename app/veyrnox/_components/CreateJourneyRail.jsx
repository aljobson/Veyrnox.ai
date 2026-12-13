import { Icon } from './Icon';

export function CreateJourneyRail({ stages, t }) {
  const current = stages.find((stage) => stage.status === 'current');
  const label = (stage) => t(`app.create.journey.${stage.id}`);
  const help = (stage) => t(`app.create.journey.${stage.id}Help`);

  return (
    <nav aria-label={t('app.create.journey.aria')} className="mb-5 border-y border-vx-border py-3">
      <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <p className="font-vx-mono text-[9px] font-bold tracking-[0.14em] text-vx-fg-muted">{t('app.create.journey.eyebrow')}</p>
        <p className="text-left text-xs text-vx-fg-muted sm:text-right" aria-live="polite">
          <strong className="text-vx-fg">{current ? label(current) : ''}</strong>{current ? ` · ${help(current)}` : ''}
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
                {complete ? <Icon name="check" size={12} /> : String(index + 1).padStart(2, '0')}
              </span>
              <span className={`mt-1 block text-[10px] font-extrabold leading-4 sm:text-xs ${currentStep || complete ? 'text-vx-fg' : 'text-vx-fg-muted'}`}>{label(stage)}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
