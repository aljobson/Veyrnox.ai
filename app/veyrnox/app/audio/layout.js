import { tOr } from '../../../../lib/i18n/translate.mjs';
import { getT } from '../../../../lib/i18n/server';
// Metadata for /app/audio: the page itself is a client component, so it cannot export it.

export async function generateMetadata() {
  const { t } = await getT();
  return { title: tOr(t, 'app.meta.audio.title', 'Audio'), alternates: { canonical: '/app/audio' } };
}

export default function Layout({ children }) {
  return children;
}
