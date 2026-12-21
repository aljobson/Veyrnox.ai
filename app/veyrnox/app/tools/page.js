import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { ToolsDirectory } from './ToolsDirectory';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { getT } from '../../../../lib/i18n/server';

const SOURCES = new Set(['image', 'video', 'audio']);

export async function generateMetadata() {
  const { t } = await getT();
  return { title: tOr(t, 'app.meta.tools.title', 'Tools'), alternates: { canonical: '/app/tools' } };
}

export default async function AppToolsPage({ searchParams }) {
  const params = await searchParams;
  const source = SOURCES.has(params?.source) ? params.source : 'image';
  return (
    <div className="min-h-dvh bg-vx-base text-vx-fg">
      <AppNav active="tools" />
      <Main className="mx-auto max-w-[1200px] px-4 pb-24 pt-8 sm:px-8 sm:pt-12">
        <ToolsDirectory source={source} />
      </Main>
    </div>
  );
}
