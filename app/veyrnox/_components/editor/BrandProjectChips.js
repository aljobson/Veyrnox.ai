'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { ConfirmDialog } from '../ConfirmDialog';

const chip = 'min-h-11 max-w-56 truncate px-3 text-xs font-bold focus-visible:outline focus-visible:outline-vx-accent';

/** The workspace's projects as filters for the files below. Remove takes a project off this list only, after a question; the project and its files stay. */
export function BrandProjectChips({ projects, selected, disabled, onSelect, onHide }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(null);
  if (!projects.length) return null;
  return <div role="group" aria-label={t('app.editor.brandAssets.projects')} data-testid="brand-projects" className="flex flex-wrap gap-2">
    {projects.map(project => <span key={project.id} className={`inline-flex max-w-full items-center rounded-full border ${selected === project.id ? 'border-vx-accent text-vx-accent' : 'border-vx-border'}`}>
      <button type="button" className={`${chip} rounded-s-full`} aria-pressed={selected === project.id} onClick={() => onSelect(selected === project.id ? '' : project.id)}>{project.name}</button>
      <button type="button" className="min-h-11 min-w-11 rounded-e-full text-sm hover:text-vx-danger focus-visible:outline focus-visible:outline-vx-accent" disabled={disabled} aria-label={t('app.editor.brandAssets.removeProject', { name: project.name })} onClick={() => setAsking(project)}>×</button>
    </span>)}
    {asking && <ConfirmDialog tone="danger" title={t('app.editor.brandAssets.deleteProject.title')} body={t('app.editor.brandAssets.deleteProject.body')} confirmLabel={t('app.editor.brandAssets.removeAsset.confirm')}
      onCancel={() => setAsking(null)} onConfirm={() => { onHide(asking); setAsking(null); }} />}
  </div>;
}
