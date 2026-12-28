import { TemplateTabs } from '../../../../components/TemplateTabs';
import Link from 'next/link';
import { Fragment } from 'react';
import StudioGallery from '../../_components/StudioGallery';
import { studioStart } from '../../../../lib/i18n/messages/motion/studioStart.mjs';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import styles from '../../_components/StudioFrame.module.css';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { SoundcloudTemplatePreview } from '../../_components/SoundcloudTemplatePreview';
import { NoPhotoIdeas } from '../../_components/NoPhotoIdeas';
import { TemplateCatalog } from '../../_components/TemplateCatalog';
import { readyTemplateCatalog } from '../../_lib/templateCatalogReady.js';
import { getT } from '../../../../lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('app.templates.metaTitle') };
}

export default async function TemplatesPage({ searchParams }) {
  const params = await searchParams;
  const selection = ['motion', 'motionProject', 'studioCard', 'artboard', 'collection', 'tools', 'frame', 'goal', 'template', 'provider', 'category', 'q']
    .find(key => params?.[key]);
  const discovery = !selection;
  const { t } = await getT();
  const catalog = readyTemplateCatalog();
  const say = key => tOr(t, 'app.studioStart.' + key, studioStart[key]);

  return (
    <div className={styles.frame}>
      <AppNav active="templates" />
      <Main className={styles.main}>
        {discovery && <TemplateTabs t={t} />}
        {discovery ? <>
          <header className={styles.templates}><h1>{say('templates')}</h1><Link className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-vx-accent hover:underline" href="/app/use-cases">{t('app.useCases.title')}</Link></header>
          <StudioGallery />
        </> : <header className="max-w-4xl">
          <p className="text-sm font-semibold text-vx-accent">{t('app.templates.eyebrow')}</p>
          <h1 className="vx-display mt-3 text-balance text-[44px] leading-[0.94] sm:text-[68px]">{t('app.templates.title')}</h1>
          <p className="mt-5 max-w-3xl text-pretty text-base leading-7 text-vx-fg-muted">
            {t('app.templates.intro')}
          </p>
        </header>}
        {discovery && <NoPhotoIdeas />}
        <Fragment key={discovery ? 'browse' : selection + '/' + params[selection]}>
          <TemplateCatalog {...catalog} />
        </Fragment>
        <SoundcloudTemplatePreview />
      </Main>
    </div>
  );
}
