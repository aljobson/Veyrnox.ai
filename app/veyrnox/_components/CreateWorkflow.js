'use client';

import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';

const ICONS = {
  image: <><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.5" /><path d="m4 18 5-5 4 4 3-3 4 4" /></>,
  video: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3Z" /></>,
  musicVideo: <><rect x="3" y="7" width="13" height="12" rx="2" /><path d="m16 10 5-3v12l-5-3M7 4h8M9 2v4" /></>,
  song: <><path d="M9 18V6l11-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
  instruments: <><path d="M4 4h16v16H4zM8 4v11m4-11v11m4-11v11M6 15v5m4-5v5m4-5v5m4-5v5" /></>,
  tools: <><path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h8M16 17h4" /><circle cx="16" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="14" cy="17" r="2" /></>,
};

function WorkflowIcon({ name }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;
}

const actionClass = 'group flex min-h-12 w-full items-center gap-3 rounded-xl border border-vx-border bg-vx-base px-3 py-2.5 text-start text-sm font-bold text-vx-fg transition-colors hover:border-vx-accent hover:text-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent';

function Action({ href, onClick, icon, label, testid }) {
  const content = <><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-vx-accent/10 text-vx-accent"><WorkflowIcon name={icon} /></span><span className="min-w-0 flex-1">{label}</span><span aria-hidden="true" className="text-vx-fg-muted transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5">→</span></>;
  if (href) return <Link href={href} prefetch={false} data-testid={testid} className={actionClass}>{content}</Link>;
  return <button type="button" data-testid={testid} onClick={onClick} className={actionClass}>{content}</button>;
}

function Group({ title, children }) {
  return <section className="rounded-2xl border border-vx-border bg-vx-panel p-3"><h3 className="px-1 pb-2 font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-fg-muted">{title}</h3><div className="space-y-2">{children}</div></section>;
}

export function CreateWorkflow({ onGoal }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="create-workflow-title" data-testid="create-workflow" className="mb-6">
      <h2 id="create-workflow-title" className="mb-3 text-sm font-black text-vx-fg">{t('app.create.goal.title')}</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <Group title={t('public.library.images')}>
          <Action icon="image" label={t('app.create.goal.image')} testid="create-workflow-image" onClick={() => onGoal('image')} />
          <Action icon="tools" label={t('label.Tools')} testid="create-workflow-image-tools" href="/app/tools?source=image" />
        </Group>
        <Group title={t('public.library.videos')}>
          <Action icon="video" label={t('app.create.goal.video')} testid="create-workflow-video" onClick={() => onGoal('video')} />
          <Action icon="musicVideo" label={t('app.music.video.home.make')} testid="create-workflow-music-video" href="/app/music/videos/new" />
          <Action icon="tools" label={t('label.Tools')} testid="create-workflow-video-tools" href="/app/tools?source=video" />
        </Group>
        <Group title={t('app.audio.title')}>
          <Action icon="song" label={t('app.music.video.song.create')} testid="create-workflow-song" href="/app/music/create" />
          <Action icon="instruments" label={t('app.music.beat.shell.instruments')} testid="create-workflow-instruments" href="/app/music/instruments" />
          <Action icon="tools" label={t('label.Tools')} testid="create-workflow-audio-tools" href="/app/tools?source=audio" />
        </Group>
      </div>
    </section>
  );
}
