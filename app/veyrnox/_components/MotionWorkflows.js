'use client';

import Link from 'next/link';
import { useState } from 'react';
import { workflows } from '../_lib/createWorkflows.js';
import { filmTools, filmToolHref } from '../_lib/filmTools.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { studioShortcuts } from '../_lib/studioShortcuts.mjs';
import { workflowCopy } from '../../../lib/i18n/messages/motion/workshop.mjs';
import { finishingText } from '../_lib/finishingText.js';
import { specialistCopy } from '../../../lib/i18n/messages/motion/specialist.mjs';
import { buildSpecialistGroups } from '../_lib/specialistTools.mjs';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { button, field } from './motionControls.js';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { useCatalog } from '../_lib/useCatalog.js';
import { buildAllToolsSections } from '../_lib/toolIcons.mjs';
import { useEditorEnabled } from './EditorFlag.js';
import { usePublishEnabled } from './PublishFlag.js';
import { useSharedNav } from './FirstRunFlag.js';
import { AllToolsView } from './AllToolsView.jsx';
import { WorkflowsPanel } from './chat/WorkflowsPanel.js';

// Share the Tools directory's live model checks and the existing skill paths.
// Hidden workspaces must remain hidden even when a template links here.
export default function MotionWorkflows({ say }) {
  const { t } = useI18n();
  const { models, loading, live, reload } = useCatalog();
  const editor = useEditorEnabled();
  const publish = usePublishEnabled();
  const { enabled: sharedNav } = useSharedNav();
  const sections = buildAllToolsSections({
    t, sharedNav, flags: { editor, publish }, includeToolsLauncher: false,
    models: live ? models.map(model => ({ ...model, capabilities: { media: model.media } })) : [],
  });
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const tr = finishingText(t);
  const term = search.trim().toLowerCase();
  const filter = groups => groups.filter(group => !category || group.id === category)
    .map(group => ({ ...group, items: group.items.filter(item =>
      [group.title, item.label].join(' ').toLowerCase().includes(term)) }))
    .filter(group => group.items.length);
  const shortcuts = [
    { id:'studio', title:tr('studio'), items:studioShortcuts.map(({ href, key }) => ({ href, label:tr(key) })) },
    { id:'guided', title:tr('guided'), items:Object.keys(workflows).map(key =>
      ({ label:tOr(t, 'app.workflow.'+key, workflowCopy[key]), href:'/app/create?workflow='+key })) },
    { id:'film-tools', title:tr('filmGroup'), items:filmTools.map(tool=>({label:tr('film.'+tool),href:filmToolHref(tool)})) },
    { id:'local', title:tr('freeTools'), items:['video','frames','extend','restyle','animate','edit'].map(key =>
      ({ label:tr(key==='edit'?'localPhoto':key==='video'?'resizeClip':key), href:'/app/create?workflow='+key+'&finish=1' })) },
  ];
  const c = key => tOr(t, 'app.workflow.specialist.' + key, specialistCopy[key]);
  const specialistAll = buildSpecialistGroups(sections, live, c);
  const specialist = filter(specialistAll);
  const links = filter(shortcuts);
  const results = filter(sections);
  return (
    <div className="mt-5 space-y-6" data-testid="workflow-directory">
      <div className="flex flex-wrap gap-3">
        <input className={field+' min-w-0 flex-1 basis-52'} type="search" aria-label={tr('tools')}
          placeholder={tr('tools')} value={search} onChange={event => setSearch(event.target.value)}/>
        <select className={field+' min-w-0 flex-1 basis-48'} aria-label={tr('allTools')} value={category}
          onChange={event => setCategory(event.target.value)}>
          <option value="">{tr('allTools')}</option>
          {[...shortcuts,...specialistAll,...sections].map(item => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select>
      </div>
      {links.map(section => <section key={section.id}>
        <h3 className="mb-2 font-bold">{section.title}</h3>
        <div className="flex flex-wrap gap-2">{section.items.map(item =>
          <Link key={item.href} href={item.href} prefetch={false} className={button+' inline-flex items-center'}>{item.label}</Link>)}</div>
      </section>)}
      {specialist.length > 0 && <section aria-labelledby="specialist-apps-title" data-testid="specialist-apps">
        <h3 id="specialist-apps-title" className="mb-2 font-bold">{c('heading')}</h3>
        <div className="space-y-4">{specialist.map(group => <div key={group.id} data-testid={'specialist-group-' + group.slug}>
          <h4 className="mb-2 text-xs font-semibold">{group.title}</h4>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{group.items.map(item => {
            const media = motionMedia(item.id);
            return <li key={item.id} className="min-w-0 overflow-hidden rounded-xl border border-vx-border bg-vx-panel">
              {media && <video controls muted playsInline preload="none" src={media+'.mp4'} poster={media+'.jpg'}
                aria-label={item.label} className="aspect-video w-full bg-black object-cover" />}
              <Link href={item.href} prefetch={false} data-testid={'specialist-link-' + item.id}
                className="flex min-h-12 flex-col items-start justify-center gap-1 p-3 hover:text-vx-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vx-accent">
                <span className="font-semibold">{item.label}</span>
                {item.needs && <span className="text-xs text-vx-fg-muted">{item.needs}</span>}
              </Link>
            </li>;
          })}</ul>
        </div>)}</div>
      </section>}
      {!category && !term && <WorkflowsPanel />}
      {live && !links.length && !specialist.length && !results.length && <p role="status">{tr('noTools')}</p>}
      {loading ? <p role="status">{say('checking')}</p>
        : live ? <AllToolsView sections={results} headingLevel={3} testId="motion-tools" />
        : <button className="min-h-11 text-vx-accent" type="button" onClick={reload}>{say('refreshTools')}</button>}
    </div>
  );
}
