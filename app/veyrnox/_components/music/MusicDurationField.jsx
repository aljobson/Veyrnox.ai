import { useI18n } from '../../../../components/I18nProvider';
import { LiveSlider } from '../LiveSlider';

const START_SECONDS = 60; // what a new song asks for; a model with a shorter range starts at its own edge
export function MusicDurationField({ id, ariaLabel, value, onChange, bounds, blockSeconds }) {
  const { t } = useI18n();
  const { min = 10, max = 60 } = bounds || {};
  const simple = id === 'music-duration';

  return (
    <div className={simple ? 'rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm' : 'text-sm'}>
      <LiveSlider id={id} label="Song duration" ariaLabel={ariaLabel} value={value} min={min} max={max} step={5} formatValue={seconds => `${seconds} seconds`}
        resetValue={Math.min(max, Math.max(min, START_SECONDS))} onChange={seconds => onChange({ target: { value: String(seconds), type: 'range' } })}
        note={blockSeconds ? t('app.music.suno.durationPrice', { count: blockSeconds }) : simple ? t('app.music.suno.durationFixed') : undefined} />
      {blockSeconds && value > 60 ? <span className="mt-2 block leading-5 text-vx-fg-muted">Longer songs take longer to generate.</span> : null}
    </div>
  );
}
