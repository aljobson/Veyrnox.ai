import { tOr } from '../../../../lib/i18n/translate.mjs';
import { getT } from '../../../../lib/i18n/server';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { CanvasWorkspace } from '../../_components/canvas/CanvasWorkspace';
import { CanvasV2Workspace } from '../../_components/canvasV2/CanvasV2Workspace';
import { CANVAS_STARTERS } from '../../_lib/canvasWorkspace';
import { canvasV2Enabled } from '../../_lib/canvasV2Switch';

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
  // Canvas V2 (Phase 1) stays behind CANVAS_V2_ENABLED, off in production; with it off this page is unchanged.
  if (canvasV2Enabled()) return <div className="vx-dark-scope min-h-dvh bg-[#202227] text-vx-fg"><AppNav active="canvas" immersive/><Main><CanvasV2Workspace requestedStarter={requestedStarter}/></Main></div>;
  return <div className="min-h-dvh bg-vx-base text-vx-fg"><AppNav active="canvas"/><Main><CanvasWorkspace requestedStarter={requestedStarter}/></Main></div>;
}
