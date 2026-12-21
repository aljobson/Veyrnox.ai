import { tOr } from '../../../../lib/i18n/translate.mjs';
import { getT } from '../../../../lib/i18n/server';
// The page is a client component, so its title lives here. Title only: the
// workflow pages under /app/features/<slug> inherit it, and must not inherit a
// canonical that points away from them.

export async function generateMetadata() {
  const { t } = await getT();
  return { title: tOr(t, 'app.meta.features.title', 'Creative workflows') };
}

export default function Layout({ children }) {
  return children;
}
