// Metadata for a public music page: its own canonical and og:url, and the track
// or creator name as the title when the read finds one (UAT F-1). A record that
// is surely missing keeps the generic title and is not indexed; a failed read
// keeps the generic title only. The page itself still shows the record.
import { OPEN_GRAPH_BASE } from '../../seo';
import { pageAlternates, openGraphLocale } from '../../../lib/i18n/metadata.mjs';
import { envConfig } from '../../../packages/db/supabase-client.js';
import { musicPublicationEnabled } from '../../../lib/musicBackend.js';

export async function musicPageMetadata({ locale, t, path, fallback, read, key, titleOf, cfg = envConfig(), enabled = musicPublicationEnabled }) {
  let title = null;
  let missing = !enabled();
  if (!missing && cfg?.supabaseUrl && cfg?.serviceRoleKey) {
    try {
      const record = await read(key, cfg);
      title = titleOf(record);
      missing = record === null;
    } catch { /* unknown: keep the generic title */ }
  }
  const alternates = pageAlternates(locale, path);
  const shown = title || fallback;
  return {
    title: shown,
    ...(missing ? { robots: { index: false } } : {}),
    alternates,
    openGraph: { ...OPEN_GRAPH_BASE, title: t('meta.siteTitle', { title: shown }), url: alternates.canonical, ...openGraphLocale(locale) },
  };
}
