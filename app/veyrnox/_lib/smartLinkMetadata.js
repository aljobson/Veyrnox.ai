// Metadata for a public SmartLink page /s/<slug> (UAT 22 Dec L-3): the link's own
// title (the root layout's template adds the brand once), its own canonical and
// og:url, and an og:title naming the link instead of the home page's.
import { OPEN_GRAPH_BASE } from '../../seo';

export function smartLinkMetadata({ t, slug, smartlink }) {
  // A missing link adds nothing: the page calls notFound(), so the global 404 page's
  // metadata (one brand, noindex) is what visitors and crawlers get (QA INFO-2).
  if (!smartlink) return {};
  const path = `/s/${encodeURIComponent(slug)}`;
  const title = String(smartlink.title || '').trim() || t('smartlink.description');
  const description = smartlink.bio || t('smartlink.description');
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...OPEN_GRAPH_BASE, title: t('meta.siteTitle', { title }), description, url: path },
  };
}
