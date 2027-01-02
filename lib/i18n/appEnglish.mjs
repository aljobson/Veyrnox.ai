// The app's English words on the server (ADR-0107). Server components load them
// (appMessages.mjs) and the HTML render reads them (components/AppI18nProvider.jsx).
// Next gives those two separate copies of every module, so they meet on globalThis.
// A Worker shares that between requests, so nothing about a request may go here.
const KEY = Symbol.for('veyrnox.i18n.appEnglish');

export const keepAppEnglish = (catalog) => { globalThis[KEY] = catalog; };
export const loadedAppEnglish = () => globalThis[KEY];
