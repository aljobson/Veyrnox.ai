'use client';
import { loadedAppEnglish } from '../lib/i18n/appEnglish.mjs';
import { I18nProvider } from './I18nProvider';

// The app's English is a cached script in the browser, so no page carries it in
// its HTML (ADR-0107). The server build drops this require, which keeps the
// catalog out of the Worker.
const inBrowser = typeof window === 'undefined' ? undefined : require('../lib/i18n/messages/app/en.mjs').default;

export function AppI18nProvider({ messages, ...props }) {
  return <I18nProvider {...props} messages={messages ?? inBrowser ?? loadedAppEnglish()} />;
}
