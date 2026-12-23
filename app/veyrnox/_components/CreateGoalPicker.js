'use client';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { CREATE_GOALS } from '../_lib/starterModels';
import { CreateControlMenu } from './create/CreateControlMenu';
import { Icon } from './Icon';

// A drop-down menu, so every choice is on the screen at once: a sheet on a phone, a panel under the button on a computer.
export function CreateGoalPicker({ goal, onChange }) {
  const { t } = useI18n();
  const row = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-start text-sm font-medium focus-visible:outline-2 focus-visible:outline-vx-accent';
  const current = CREATE_GOALS.some(option => option.id === goal) ? goal : CREATE_GOALS[0].id;
  const currentLabel = t(`public.library.${current}`);
  return <CreateControlMenu data-testid="create-workflow" label={t('app.create.goal.label')} value={<span className="capitalize">{currentLabel}</span>} valueText={currentLabel}
    icon={current} closeLabel={t('app.templates.close')} triggerProps={{ 'data-testid': 'create-goal-menu' }}>
    <div role="group" aria-label={t('app.create.goal.label')} className="flex flex-col gap-1">
      {CREATE_GOALS.map(option => <button key={option.id} type="button" data-chip-option data-testid={`create-goal-${option.id}`} aria-pressed={goal === option.id} onClick={() => onChange(option.id)}
        className={`${row} ${goal === option.id ? 'bg-vx-base text-vx-accent' : 'text-vx-fg'}`}>
        <Icon name={option.id} size={20} /><span data-testid={`create-workflow-${option.id}`} className="flex-1 capitalize">{t(`public.library.${option.id}`)}</span>
        {goal === option.id ? <Icon name="check" size={16} /> : null}
      </button>)}
      <Link href="/app/music/videos/new" prefetch={false} data-testid="create-goal-music-video" className={`${row} text-vx-fg`}>
        <Icon name="filmSlate" size={20} /><span data-testid="create-workflow-music-video">{t('app.create.workflow.musicVideo.label')}</span>
      </Link>
      <Link href="/app/music/create" prefetch={false} data-testid="create-workflow-song" className={`${row} text-vx-fg`}>
        <Icon name="musicNote" size={20} />{t('app.create.workflow.song.label')}
      </Link>
    </div>
  </CreateControlMenu>;
}
