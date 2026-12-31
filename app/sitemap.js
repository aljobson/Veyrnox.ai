import { SITE_URL } from './seo';
import { LOCALES, isLocalizedPath, languageAlternates, localesEnabled } from '../lib/i18n/locales.mjs';
import { listModelsForDetails, shelfModels } from './veyrnox/_lib/modelPages';
import { readPublicCatalog } from '../lib/publicCatalog.js';
import { comparisonSlugs } from '../lib/comparePairs';
import { GALLERY_PRESETS } from './veyrnox/_lib/templates';
import { publishedImageTemplates } from './veyrnox/_lib/imageTemplates.js';
import { GUIDES } from './veyrnox/_lib/guides';
import { oddlingSitemapPaths, oddlingsPublicEnabled } from './veyrnox/_lib/oddlingsPublic';
import { REMAKE_CHALLENGE_PATH, remakeChallengeListed } from '../lib/remakeChallenge.js';
import { REFERRAL_PROGRAM_PATH, referralProgramOpen } from '../lib/referralProgram.js';
import { editorialSeries } from './veyrnox/social-cinema/editorialSeries';

// Request-time metadata: image URLs follow the current publication gate.
// Video paths are bundled once; they require no catalog lookup or page rendering.
const videoTemplatePaths = GALLERY_PRESETS.map(template => `/presets/${template.id}`);
export const dynamic = 'force-dynamic';

// Public sitemap for veyrnox.ai. Every URL is the public path produced by the
// rewrites in next.config.mjs, never the app/veyrnox/* source path. Announced
// to crawlers by the Sitemap line in app/robots.js.
//
// Absent on purpose: /app and /m are auth-gated and disallowed in robots.txt,
// and /design-system sets robots.index false in its own layout — listing a
// page we ask not to be indexed is a contradiction Search Console reports as
// an error.
export default async function sitemap() {
  // A page with translations lists each language as an alternate (ADR-0107),
  // and only while languages are on.
  const languages = localesEnabled() ? LOCALES : [];
  const page = (path, changeFrequency, priority, lastModified) => ({
    url: `${SITE_URL}${path}`,
    changeFrequency,
    priority,
    ...(lastModified ? { lastModified } : {}),
    ...(languages.length && isLocalizedPath(path || '/')
      ? { alternates: { languages: Object.fromEntries(Object.entries(languageAlternates(path || '/')).filter(([k]) => k !== 'x-default').map(([k, v]) => [k, `${SITE_URL}${v === '/' ? '' : v}`])) } }
      : {}),
  });
  return [
    page('', 'weekly', 1.0),
    page('/about', 'yearly', 0.4),
    page('/support', 'yearly', 0.4),
    page('/pricing', 'monthly', 0.9),
    page('/benchmark', 'monthly', 0.7),
    page('/leaving-higgsfield', 'monthly', 0.5),
    page('/publish', 'monthly', 0.7),
    page('/presets', 'weekly', 0.7),
    ...videoTemplatePaths.map(path => page(path, 'monthly', 0.5)),
    ...publishedImageTemplates().map(t => page(`/presets/${t.id}`, 'monthly', 0.5)),
    page('/models', 'weekly', 0.8),
    page('/editors', 'monthly', 0.8),
    page('/use-cases', 'weekly', 0.7),
    page('/image-use-cases', 'weekly', 0.7),
    page('/video-effects', 'weekly', 0.7),
    page('/photo-effects', 'weekly', 0.7),
    page('/tools', 'weekly', 0.7),
    page('/guides', 'monthly', 0.6),
    ...GUIDES.map((g) => page(`/guides/${g.id}`, 'monthly', 0.5)),
    ...oddlingPages(page),
    ...(remakeChallengeListed() ? [page(REMAKE_CHALLENGE_PATH, 'weekly', 0.6)] : []),
    ...(referralProgramOpen() ? [page(REFERRAL_PROGRAM_PATH, 'monthly', 0.6)] : []),
    page('/social-cinema', 'weekly', 0.7),
    ...editorialSeries.map((series) => page(`/social-cinema/series/${series.slug}`, 'weekly', 0.6)),
    page('/legal/terms', 'yearly', 0.3),
    page('/legal/privacy', 'yearly', 0.3),
    page('/legal/gdpr', 'yearly', 0.3),
    page('/legal/refund', 'yearly', 0.3),
    page('/legal/aup', 'yearly', 0.3),
    page('/legal/cinema-content', 'yearly', 0.3),
    ...(await modelPages(page)),
    ...(await comparePages(page)),
  ];
}

// The public Oddlings gallery is behind ODDLINGS_PUBLIC_ENABLED. Closed, its
// routes answer not-found, so listing them would send a crawler to errors.
// The index comes first in the list, then one page per character.
function oddlingPages(page) {
  if (!oddlingsPublicEnabled()) return [];
  const [index, ...characters] = oddlingSitemapPaths();
  return [page(index, 'weekly', 0.7), ...characters.map((path) => page(path, 'monthly', 0.5))];
}

// The catalog being unreachable must not take the sitemap down with it.
async function modelPages(page) {
  try {
    return (await listModelsForDetails()).map((m) => page(`/models/${encodeURIComponent(m.id)}`, 'weekly', 0.6, m.updatedAt));
  } catch (err) {
    console.error('[sitemap] catalog unavailable; model pages omitted:', err && err.message);
    return [];
  }
}

// Same-kind pairs among the first models of each kind. Left out when the
// catalog is unreachable: the bundled fallback list is not a source of truth
// for pages that compare live prices.
async function comparePages(page) {
  try {
    return comparisonSlugs(shelfModels(await readPublicCatalog())).map((slug) => page(`/compare/${slug}`, 'weekly', 0.5));
  } catch (err) {
    console.error('[sitemap] catalog unavailable; comparisons omitted:', err && err.message);
    return [];
  }
}
