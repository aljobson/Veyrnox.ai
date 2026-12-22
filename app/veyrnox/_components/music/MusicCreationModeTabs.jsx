import { MusicCreateIcon } from './MusicCreateIcon';
import { useI18n } from '../../../../components/I18nProvider';

export function MusicCreationModeTabs({ mode, onChange, disabled }) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('app.music.suno.create.modeGroup')}
      className="grid w-fit grid-cols-2 rounded-2xl bg-vx-base p-1 text-sm font-bold"
    >
      {[
        { value: 'simple', label: t('app.music.suno.create.modeDescribe'), icon: 'describe' },
        { value: 'custom', label: t('app.music.suno.create.modeLyrics'), icon: 'lyrics' },
      ].map((item) => (
        <button
          key={item.value}
          type="button"
          disabled={disabled}
          aria-pressed={mode === item.value}
          onClick={() => onChange(item.value)}
          className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 transition-[background-color,color,box-shadow] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent ${mode === item.value ? 'bg-vx-panel-raised text-vx-fg shadow-[inset_0_0_0_1px_rgb(var(--vx-border))]' : 'text-vx-fg-muted hover:bg-vx-panel hover:text-vx-fg'}`}
        >
          <MusicCreateIcon name={item.icon} className="h-5 w-5" />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}
