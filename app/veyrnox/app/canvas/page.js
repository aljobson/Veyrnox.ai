import { tOr } from '../../../../lib/i18n/translate.mjs';
import { getT } from '../../../../lib/i18n/server';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { CanvasWorkspace } from '../../_components/canvas/CanvasWorkspace';
import { CANVAS_STARTERS } from '../../_lib/canvasWorkspace';

export async function generateMetadata() {
  const { t } = await getT();
  return {
    title: tOr(t, 'app.film.canvas.metaTitle', 'Infinite Canvas'),
    description: tOr(t, 'app.film.canvas.metaDescription', 'Plan films, music videos and creative generations on a visual Veyrnox.ai canvas.'),
    robots: { index: false, follow: false },
  };
}

export default async function CanvasPage({ searchParams }) {
  const params = await searchParams;
  const requestedStarter = CANVAS_STARTERS.includes(params?.starter) ? params.starter : 'blank';
  return <div className="min-h-dvh bg-vx-base text-vx-fg"><AppNav active="canvas"/><Main><CanvasWorkspace requestedStarter={requestedStarter}/></Main></div>;
}
