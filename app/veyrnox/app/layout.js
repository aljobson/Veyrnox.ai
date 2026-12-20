import { appRuntimeFlag } from '../../../lib/appRuntime.js';
import { ratingPromptUrl } from '../../../lib/appRating.js';
import { AppRatingPrompt } from '../_components/AppRatingPrompt';
import { I18nProvider } from '../../../components/I18nProvider';
import { FirstRunFlagProvider } from '../_components/FirstRunFlag';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { localeInfo, localesEnabled } from '../../../lib/i18n/locales.mjs';
import { getT } from '../../../lib/i18n/server';
// ADR-0060: framework scripts must use this request's nonce, never cached HTML.
export const dynamic = 'force-dynamic';

// Metadata for /app (Explore). Child routes — create, library, credits,
// admin — override the title from their own layouts.
export async function generateMetadata() {
  const { t } = await getT();
  const title = tOr(t, 'app.meta.explore.title', 'Explore');
  const description = tOr(t, 'app.meta.explore.description', 'Browse curated presets pinned to their best-fit model, each priced up front. Open one to generate on your credit balance.');
  return {
    // The default uses the root template; descendants inherit this same suffix.
    title: { default: title, template: '%s — Veyrnox.ai' },
    description,
    alternates: { canonical: '/app' },
  };
}

// It stays mounted here while pages change, so a Win followed by a click still asks. The app's words arrive one level
// further in (template.js), so this brings the four it needs.
async function RatingRequest({ url }) {
  const { locale, t } = await getT();
  const messages = Object.fromEntries(['rate.title', 'rate.body', 'rate.store', 'rate.later'].map(key => [key, t(key)]));
  const info = localeInfo(locale);
  return <I18nProvider locale={locale} enabled={localesEnabled()} messages={messages}><div lang={info.hreflang} dir={info.dir}><AppRatingPrompt url={url} /></div></I18nProvider>;
}

export default function Layout({ children }) {
  const rateUrl = ratingPromptUrl();
  return <FirstRunFlagProvider enabled={appRuntimeFlag('firstRun')}>{children}{rateUrl && <RatingRequest url={rateUrl} />}</FirstRunFlagProvider>;
}
