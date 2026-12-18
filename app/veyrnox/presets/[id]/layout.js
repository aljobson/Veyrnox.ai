import { connection } from 'next/server';
import { HardPaywallGate } from '../../_components/HardPaywallGate';
import { hardPaywallEnabled } from '../../../../lib/hardPaywall.js';
import { I18nProvider } from '../../../../components/I18nProvider';
import { getLocale } from '../../../../lib/i18n/server';
import { localesEnabled } from '../../../../lib/i18n/locales.mjs';
import { appMessagesFor } from '../../../../lib/i18n/appMessages.mjs';

// Inline template and swap confirmations also live outside the app shell.
// Keep the public catalogue inherited and pass only the offer strings here.
export default async function PresetLayout({ children }) {
  await connection();
  const locale = await getLocale();
  const catalog = await appMessagesFor(locale);
  const messages = Object.fromEntries(Object.entries(catalog).filter(([key]) =>
    /^app\.(b90\.|hardPaywall\.|paywall\.|credits\.|publish\.plan\.|create\.credits)/.test(key)));
  return (
    <I18nProvider locale={locale} enabled={localesEnabled()} messages={messages}>
      <HardPaywallGate enabled={hardPaywallEnabled()}>{children}</HardPaywallGate>
    </I18nProvider>
  );
}
