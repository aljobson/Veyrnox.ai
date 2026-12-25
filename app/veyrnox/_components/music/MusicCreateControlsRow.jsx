import { useI18n } from '../../../../components/I18nProvider';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';
import { Icon } from '../Icon';
import { ControlChip } from '../create/ControlChip';
import { ControlPopover } from '../create/ControlPopover';
import { useMusicCreateSession } from './MusicCreateSession';
export function MusicCreateControlsRow({ instrumental, locked, onInstrumental, duration, durationText, durationDisabled, models, modelText, style }) {
  const { t } = useI18n();
  const kinds = useMusicCreateSession()?.kinds;
  return <>{kinds}<div className="flex gap-2 [&>div]:min-w-0 [&>div]:flex-1 [&>button]:min-w-0 [&>button]:flex-1">
    <ControlChip icon={instrumental || locked ? 'musicNote' : 'microphone'} label={t('app.music.suno.instrumental')} value={instrumental || locked ? undefined : t('app.music.suno.vocals')} pressed={Boolean(instrumental || locked)} disabled={locked} onClick={() => onInstrumental(!instrumental)} />
    {duration && <ControlPopover closeLabel={t('authGate.close')} disabled={durationDisabled} icon="timer" label={t('app.music.suno.duration')} value={durationText}>{duration}</ControlPopover>}
    {models && <ControlPopover closeLabel={t('authGate.close')} icon="sparkle" label={t('app.music.suno.model')} value={modelText}>{models}</ControlPopover>}
    <ControlPopover closeLabel={t('authGate.close')} alignEnd icon="sliders" label={t('app.music.suno.style')}><div className="space-y-4">{style}</div></ControlPopover>
  </div></>;
}

export function MusicModelChoices({ models, selected, onSelect, custom = false }) {
  const { t, locale } = useI18n();
  return <div role="group" aria-label={t('app.music.suno.model')} className="space-y-2">{models.map(item => {
    const reason = item.available === false ? (item.requires_paid_plan === true ? 'plan_required' : 'custom_unavailable') : custom && !item.generation_modes?.includes('custom') ? 'custom_unavailable' : null;
    return <button key={item.id} type="button" aria-pressed={selected === item.id} disabled={Boolean(reason)} onClick={() => onSelect(item.id)} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-vx-border px-3 py-2 text-start aria-pressed:border-vx-accent">
      <span className={reason ? 'opacity-40' : undefined}>
        {item.name}
        {Number.isFinite(item.total_credits) && <> · {t(pluralKey(t, locale, 'app.music.suno.credits', item.total_credits), { count: item.total_credits.toLocaleString(locale) })}</>}
      </span>
      {reason ? <span className="max-w-[60%] text-xs text-vx-fg-muted">{t(`app.music.suno.hint.${reason}`)}</span> : null}
      {selected === item.id ? <Icon name="check" size={14} className="shrink-0 text-vx-accent" /> : null}
    </button>;
  })}</div>;
}
