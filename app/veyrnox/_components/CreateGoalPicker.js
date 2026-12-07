'use client';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { CREATE_GOALS } from '../_lib/starterModels';
import { Icon } from './Icon';

export function CreateGoalPicker({ goal, onChange }) {
  const { t } = useI18n();
  const segment = 'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-vx-accent';
  return <div data-testid="create-workflow" role="group" aria-label={t('app.create.goal.label')} className="inline-flex gap-1 rounded-2xl border border-vx-border bg-vx-panel p-1">
    {CREATE_GOALS.map(option => <button key={option.id} type="button" data-testid={`create-goal-${option.id}`} aria-pressed={goal === option.id} onClick={() => onChange(option.id)}
      className={`${segment} ${goal === option.id ? 'bg-vx-base text-vx-accent' : 'text-vx-fg-muted'}`}>
      <Icon name={option.id} size={20} /><span data-testid={`create-workflow-${option.id}`} className="capitalize">{t(`public.library.${option.id}`)}</span>
    </button>)}
    <Link href="/app/music/videos/new" prefetch={false} data-testid="create-goal-music-video" className={`${segment} text-vx-fg-muted`}>
      <Icon name="filmSlate" size={20} /><span data-testid="create-workflow-music-video">{t('app.create.workflow.musicVideo.label')}</span>
    </Link>
    <Link href="/app/music/create" prefetch={false} data-testid="create-workflow-song" className={`${segment} text-vx-fg-muted`}>
      <Icon name="musicNote" size={20} />{t('app.create.workflow.song.label')}
    </Link>
  </div>;
}
