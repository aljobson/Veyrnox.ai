'use client';

import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { Icon } from './Icon';

const ICONS = {
  image: <><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.5" /><path d="m4 18 5-5 4 4 3-3 4 4" /></>,
  video: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3Z" /></>,
  musicVideo: <><rect x="3" y="7" width="13" height="12" rx="2" /><path d="m16 10 5-3v12l-5-3M7 4h8M9 2v4" /></>,
  song: <><path d="M9 18V6l11-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
};

function WorkflowIcon({ name }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;
}

const actionClass = 'group flex min-h-28 w-full flex-col items-start rounded-2xl border border-vx-border bg-vx-panel p-4 text-start text-vx-fg transition-[border-color,background-color,scale] hover:border-vx-accent hover:bg-vx-base active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-vx-accent';

function Action({ href, onClick, icon, label, description, testid }) {
  const content = <><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-vx-accent/10 text-vx-accent"><WorkflowIcon name={icon} /></span><span className="mt-4 text-sm font-black">{label}</span>{description ? <span className="mt-1 text-xs leading-5 text-vx-fg-muted">{description}</span> : null}<span aria-hidden="true" className="mt-auto pt-3 text-vx-accent transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"><Icon name="arrowRight" size={16} className="rtl:-scale-x-100" /></span></>;
  if (href) return <Link href={href} prefetch={false} data-testid={testid} className={actionClass}>{content}</Link>;
  return <button type="button" data-testid={testid} onClick={onClick} className={actionClass}>{content}</button>;
}

export function CreateWorkflow({ onGoal }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="create-workflow-title" data-testid="create-workflow" className="mb-6">
      <h2 id="create-workflow-title" className="mb-3 text-sm font-black text-vx-fg">{t('app.create.goal.title')}</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Action icon="image" label={t('app.create.workflow.image.label')} description={t('app.create.workflow.image.description')} testid="create-workflow-image" onClick={() => onGoal('image')} />
        <Action icon="video" label={t('app.create.workflow.video.label')} description={t('app.create.workflow.video.description')} testid="create-workflow-video" onClick={() => onGoal('video')} />
        <Action icon="musicVideo" label={t('app.create.workflow.musicVideo.label')} description={t('app.create.workflow.musicVideo.description')} testid="create-workflow-music-video" href="/app/music/videos/new" />
        <Action icon="song" label={t('app.create.workflow.song.label')} description={t('app.create.workflow.song.description')} testid="create-workflow-song" href="/app/music/create" />
      </div>
    </section>
  );
}
