'use client';

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { TemplateCatalog } from './TemplateCatalog';
import { Bone, Bones, Skeleton } from './Skeleton';

function validCatalog(value) {
  return value && ['kling', 'seedance', 'veo', 'suno'].every(key => Array.isArray(value[key]));
}

export function HomeTemplateCatalog() {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt(value => value + 1);
  }, []);

  useEffect(() => {
    let live = true;
    fetch('/api/template-catalog/ready')
      .then(response => response.ok ? response.json() : null)
      .then(body => {
        if (!live) return;
        if (validCatalog(body)) setCatalog(body);
        else setFailed(true);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [attempt]);

  if (catalog) return <TemplateCatalog {...catalog} />;
  if (failed) return (
    <div role="status" className="rounded-2xl border border-vx-border bg-vx-panel p-6 text-sm text-vx-fg-body">
      <p>{t('app.templates.unavailable')}</p>
      <button type="button" onClick={retry} className="vx-press mt-4 min-h-11 rounded-full border border-vx-border px-5 font-bold text-vx-accent hover:border-vx-accent">{t('app.templates.retry')}</button>
    </div>
  );
  // The catalogue's own shell: provider tabs, heading with search, card grid.
  return (
    <Skeleton label={t('app.templates.loading')} className="mt-10">
      <Bones count={4} className="flex flex-wrap gap-2" itemClassName="h-11 w-24 rounded-full" />
      <div className="mt-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <Bone className="h-9 w-64 rounded-xl sm:h-11 sm:w-80" />
          <Bone className="mt-2 h-6 w-72 max-w-full rounded-full" />
        </div>
        <Bone className="h-11 w-full max-w-sm rounded-xl" />
      </div>
      <Bones count={8} className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" itemClassName="aspect-[4/5] rounded-2xl" />
    </Skeleton>
  );
}
