import { AgeConfirmationGate } from '../_components/AgeConfirmationGate';
import { ageConfirmationEnabled } from '../../../lib/minimumAge';
import { accountDeletionEnabled } from '../../../lib/accountDeletion';
import { CheckInHost } from '../_components/CheckInHost';
import FeatureTour from '../_components/FeatureTour';
import { HardPaywallGate } from '../_components/HardPaywallGate';
import { hardPaywallEnabled } from '../../../lib/hardPaywall.js';
import { appRuntimeFlag } from '../../../lib/appRuntime.js';
import { I18nProvider } from '../../../components/I18nProvider';
import { getT } from '../../../lib/i18n/server';
import { localeInfo, localesEnabled } from '../../../lib/i18n/locales.mjs';

// A route boundary also loads messages when a public Link enters the app.
// Root layouts persist across navigation; the app template gets the new request.
// The hard paywall (ADR-0314) wraps the page and the daily check-in, so a locked account reaches neither.
export default async function AppTemplate({ children }) {
  const { locale, messages } = await getT();
  const info = localeInfo(locale);
  return (
    <I18nProvider locale={locale} enabled={localesEnabled()} messages={messages}>
      <div lang={info.hreflang} dir={info.dir} data-app-locale={locale}><AgeConfirmationGate enabled={ageConfirmationEnabled()} deletionEnabled={accountDeletionEnabled()}><HardPaywallGate enabled={hardPaywallEnabled()} firstRun={appRuntimeFlag('firstRun')}>{children}<CheckInHost /><FeatureTour /></HardPaywallGate></AgeConfirmationGate></div>
    </I18nProvider>
  );
}
