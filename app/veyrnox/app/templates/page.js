import Link from 'next/link';
import { Trends } from '../../_components/Trends';
import { Fragment } from 'react';
import StudioGallery from '../../_components/StudioGallery';
import { studioStart } from '../../../../lib/i18n/messages/motion/studioStart.mjs';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import styles from '../../_components/StudioFrame.module.css';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { SoundcloudTemplatePreview } from '../../_components/SoundcloudTemplatePreview';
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
  const trends = discovery && params?.view === 'trends';
  const { t } = await getT();
  const catalog = readyTemplateCatalog();
  const say = key => tOr(t, 'app.studioStart.' + key, studioStart[key]);

  return (
    <div className={styles.frame}>
      <AppNav active="templates" />
      <Main className={styles.main}>
        {discovery && <nav aria-label={say('templates')} className="flex justify-center gap-6 py-4 text-sm font-semibold">
          <Link href="/app/templates" aria-current={!trends ? 'page' : undefined} className="py-2 aria-[current=page]:border-b-2 aria-[current=page]:border-vx-accent">{say('templates')}</Link>
          <Link href="/app/templates?view=trends" aria-current={trends ? 'page' : undefined} className="py-2 aria-[current=page]:border-b-2 aria-[current=page]:border-vx-accent">{t('trends.title')}</Link>
        </nav>}
        {trends ? <Trends initialTrend={params?.trend} /> : <>
          {discovery ? <>
            <header className={styles.templates}><h1>{say('templates')}</h1></header>
            <StudioGallery />
          </> : <header className="max-w-4xl">
            <p className="text-sm font-semibold text-vx-accent">{t('app.templates.eyebrow')}</p>
            <h1 className="vx-display mt-3 text-balance text-[44px] leading-[0.94] sm:text-[68px]">{t('app.templates.title')}</h1>
            <p className="mt-5 max-w-3xl text-pretty text-base leading-7 text-vx-fg-muted">
              {t('app.templates.intro')}
            </p>
          </header>}
          <Fragment key={discovery ? 'browse' : selection + '/' + params[selection]}>
            <TemplateCatalog {...catalog} />
          </Fragment>
          <SoundcloudTemplatePreview />
        </>}
      </Main>
    </div>
  );
}
