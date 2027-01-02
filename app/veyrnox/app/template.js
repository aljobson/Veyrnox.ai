import { AgeConfirmationGate } from '../_components/AgeConfirmationGate';
import { ageConfirmationEnabled } from '../../../lib/minimumAge';
import { accountDeletionEnabled } from '../../../lib/accountDeletion';
import { CheckInHost } from '../_components/CheckInHost';
import FeatureTour from '../_components/FeatureTour';
import { HardPaywallGate } from '../_components/HardPaywallGate';
import { appRuntimeFlag } from '../../../lib/appRuntime.js';
import { librarySyncEnabled } from '../../../lib/librarySync.js';
import { AppI18nProvider } from '../../../components/AppI18nProvider';
import { getT } from '../../../lib/i18n/server';
import { localeInfo, localesEnabled } from '../../../lib/i18n/locales.mjs';

// A route boundary also loads messages when a public Link enters the app.
// Root layouts persist across navigation; the app template gets the new request.
// The hard paywall (ADR-0314) wraps the app. The daily check-in (ADR-0257) shows itself to paying members only.
// data-library-sync tells the browser whether the server keeps favourites and drafts (ADR-0340), so a switched-off
// server is not asked on every page load (UAT G-4).
export default async function AppTemplate({ children }) {
  const { locale, messages } = await getT();
  const info = localeInfo(locale);
  return (
    <AppI18nProvider locale={locale} enabled={localesEnabled()} messages={messages}>
      <div lang={info.hreflang} dir={info.dir} data-app-locale={locale} data-library-sync={librarySyncEnabled() ? 'on' : 'off'}><AgeConfirmationGate enabled={ageConfirmationEnabled()} deletionEnabled={accountDeletionEnabled()}><HardPaywallGate onboarding firstRun={appRuntimeFlag('firstRun')}>{children}<CheckInHost /><FeatureTour /></HardPaywallGate></AgeConfirmationGate></div>
    </AppI18nProvider>
  );
}
