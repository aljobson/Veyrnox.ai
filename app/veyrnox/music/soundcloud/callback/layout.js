import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { I18nProvider } from '../../../../../components/I18nProvider';
import { appMessagesFor } from '../../../../../lib/i18n/appMessages.mjs';
import { localeFromCookie } from '../../../../../lib/i18n/localeCookie.mjs';
import { localeInfo, localesEnabled } from '../../../../../lib/i18n/locales.mjs';
import { soundcloudPublishEnabled } from '../../../../../lib/music/soundcloudConfig.js';

// This page sits outside /app, so it brings the app's SoundCloud words itself,
// in the language the person chose inside the app.
async function soundcloudWords() {
  const locale = localesEnabled() ? localeFromCookie((await headers()).get('cookie')) : 'en';
  const catalog = await appMessagesFor(locale);
  return { locale, messages: Object.fromEntries(Object.entries(catalog).filter(([key]) => key.startsWith('app.music.soundcloud.'))) };
}

// The address holds a one-time sign-in code, so it is never indexed and never passed on to another site.
export async function generateMetadata() {
  const { messages } = await soundcloudWords();
  return { title: messages['app.music.soundcloud.menu'], robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

export default async function SoundcloudCallbackLayout({ children }) {
  const { locale, messages } = await soundcloudWords();
  if (!soundcloudPublishEnabled()) notFound();
  const info = localeInfo(locale);
  return <I18nProvider locale={locale} enabled={localesEnabled()} messages={messages}>
    <div lang={info.hreflang} dir={info.dir}>{children}</div>
  </I18nProvider>;
}
