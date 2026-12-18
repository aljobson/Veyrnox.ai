'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { useCatalog } from '../../_lib/useCatalog';
import { toolGroups, toolNeeds } from '../../_lib/tools';
import { buildAllToolsSections } from '../../_lib/toolIcons.mjs';
import { useEditorEnabled } from '../../_components/EditorFlag';
import { usePublishEnabled } from '../../_components/PublishFlag';
import { useSharedNav } from '../../_components/FirstRunFlag';
import { Icon } from '../../_components/Icon';
import { ToolIcon } from '../../_components/ToolIcon';
import { AllToolsView } from '../../_components/AllToolsView';

const SOURCE_TITLES = { image: 'tools.title.image', video: 'tools.title.video', audio: 'tools.title.audio' };

function sourceModels(models, source) {
  return models
    .filter((model) => model.media?.[source]?.required === true)
    .map((model) => ({ ...model, capabilities: { media: model.media } }));
}

export function ToolsDirectory({ source }) {
  const { t } = useI18n();
  const { models, loading, live, reload } = useCatalog();
  const editorEnabled = useEditorEnabled();
  const publishEnabled = usePublishEnabled();
  const { enabled: sharedNav } = useSharedNav();
  const groups = toolGroups(sourceModels(models, source));
  const allToolsSections = useMemo(() => buildAllToolsSections({
    t,
    flags: { editor: editorEnabled, publish: publishEnabled },
    sharedNav,
    models: models.map((model) => ({ ...model, capabilities: { media: model.media } })),
    includeToolsLauncher: false,
  }), [t, editorEnabled, publishEnabled, sharedNav, models]);
  const say = (key, fallback) => tOr(t, key, fallback);
  return (
    <>
      <header className="max-w-3xl">
        {source === 'image' && <h1 className="vx-display text-[40px] leading-none sm:text-[58px]">{t('tools.title.image')}</h1>}
        {source === 'video' && <h1 className="vx-display text-[40px] leading-none sm:text-[58px]">{t('tools.title.video')}</h1>}
        {source === 'audio' && <h1 className="vx-display text-[40px] leading-none sm:text-[58px]">{t('tools.title.audio')}</h1>}
        <p className="mt-4 max-w-2xl text-sm leading-6 text-vx-fg-muted">{t('tools.lead')}</p>
      </header>

      <nav aria-label={t('label.Tools')} className="mt-6 flex flex-wrap gap-2">
        {Object.entries(SOURCE_TITLES).map(([id, key]) => <Link key={id} href={`/app/tools?source=${id}`} data-testid={`app-tools-tab-${id}`} aria-current={source === id ? 'page' : undefined} className={`min-h-11 rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors ${source === id ? 'border-vx-accent bg-vx-accent/[0.07] text-vx-fg' : 'border-vx-border text-vx-fg-body hover:border-vx-fg-muted hover:text-vx-fg'}`}>{t(key)}</Link>)}
      </nav>

      {loading && <p role="status" className="mt-8 text-sm text-vx-fg-muted">{t('chrome.toolsLoading')}</p>}
      {!loading && !live && <button type="button" onClick={reload} className="mt-6 min-h-11 rounded-xl border border-vx-border px-4 text-sm font-bold hover:border-vx-accent">{t('recovery.retry')}</button>}
      {!loading && !live && groups.length === 0 && <p className="mt-8 text-sm text-vx-fg-body">{t('tools.empty', { studio: t('tools.studio') })}</p>}
      {!loading && live && groups.length === 0 && <p className="mt-8 text-sm text-vx-fg-body">{t('tools.none', { studio: t('tools.studio') })}</p>}

      <div className="mt-8 grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid={`app-tools-${source}`}>
        {groups.map((group) => <section key={group.key} className="rounded-2xl border border-vx-border bg-vx-panel p-4">
          <div className="flex items-start gap-3">
            <span className="vx-tool-surface grid size-12 shrink-0 place-items-center rounded-2xl"><ToolIcon name={group.key} size={28} /></span>
            <div><h2 className="font-black">{say(`tools.t.${group.key}.label`, group.label)}</h2><p className="mt-1 text-xs leading-5 text-vx-fg-muted">{say(`tools.t.${group.key}.blurb`, group.blurb)}</p></div>
          </div>
          <ul className="mt-3 divide-y divide-vx-border">
            {group.tools.map((model) => <li key={model.id}>
              <Link href={`/app/create?model=${encodeURIComponent(model.id)}`} className="group flex min-h-12 items-center gap-3 py-2 text-sm hover:text-vx-accent">
                <span className="min-w-0 flex-1"><span className="block truncate font-bold">{model.name}</span><span className="block text-[11px] text-vx-fg-muted">{t('tools.needs', { what: toolNeeds(model, t) })}</span></span>
                <span className="shrink-0 font-vx-mono text-xs font-bold text-vx-money">{model.credits} cr</span><Icon name="arrowRight" size={14} className="rtl:-scale-x-100" />
              </Link>
            </li>)}
          </ul>
        </section>)}
      </div>

      {allToolsSections.length > 0 && (
        <section aria-labelledby="all-tools-directory-heading" className="vx-tool-surface mt-12 rounded-2xl border border-vx-border pt-6">
          <h2 id="all-tools-directory-heading" className="px-4 text-2xl font-bold">{t('tools.allTools')}</h2>
          <AllToolsView sections={allToolsSections} headingLevel={3} />
        </section>
      )}
    </>
  );
}
