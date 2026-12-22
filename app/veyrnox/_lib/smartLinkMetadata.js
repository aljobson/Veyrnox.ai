// Metadata for a public SmartLink page /s/<slug> (UAT 22 Dec L-3): the link's own
// title (the root layout's template adds the brand once), its own canonical and
// og:url, and an og:title naming the link instead of the home page's.
import { OPEN_GRAPH_BASE } from '../../seo';

export function smartLinkMetadata({ t, slug, smartlink }) {
  const path = `/s/${encodeURIComponent(slug)}`;
  if (!smartlink) {
    // "Link not found — Veyrnox.ai" already names the brand: absolute keeps the template off it.
    return { title: { absolute: t('smartlink.notFound') }, robots: { index: false }, alternates: { canonical: path } };
  }
  const title = String(smartlink.title || '').trim() || t('smartlink.description');
  const description = smartlink.bio || t('smartlink.description');
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...OPEN_GRAPH_BASE, title: t('meta.siteTitle', { title }), description, url: path },
  };
}
