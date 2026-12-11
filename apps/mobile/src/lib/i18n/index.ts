import { DEFAULT_LOCALE, isRtl, matchTag, resolveLocale, type LocaleCode } from './locales';
import { createTranslator, type Catalogs, type Translator, type Vars } from './translate';
import en from './messages/en';
import es from './messages/es';
import zh from './messages/zh';
import hi from './messages/hi';
import ar from './messages/ar';
import fr from './messages/fr';
import pt from './messages/pt';
import ru from './messages/ru';
import ja from './messages/ja';
import de from './messages/de';
import ko from './messages/ko';
import { deviceLanguageTags, readDeviceSources, resolveActive } from './device';
import { currencyText, numberText } from './numbers';

// Every language ships the web's translations of the strings the app shares with the site (generated, see
// scripts/sync-web-i18n.mjs); a key a language lacks reads English, never a bare key. Which languages are switched on is
// ACTIVE_LOCALES below.
export const CATALOGS: Catalogs = { en, es, zh, hi, ar, fr, pt, ru, ja, de, ko };

let current: Translator = createTranslator(DEFAULT_LOCALE, CATALOGS);

// Languages switched on for the app. The other catalogs ship with the web's translations of the strings the two
// share, but a screen would read as a mix until the localization process returns the app-only strings, so only
// English is on. Turning a language on is adding its code here (ADR-0132).
export const ACTIVE_LOCALES: readonly LocaleCode[] = ['en'];

// Called once at start: the device's first language that is switched on, else English.
export function applyDeviceLocale(): LocaleCode {
    current = createTranslator(resolveActive(deviceLanguageTags(readDeviceSources()), ACTIVE_LOCALES), CATALOGS);
    return current.locale;
}

export function setLocaleFromDevice(tags: readonly string[]): LocaleCode {
    current = createTranslator(resolveLocale(tags), CATALOGS);
    return current.locale;
}

// A language the person picked on purpose. It shows at once if that language is switched on, otherwise the app stays as it
// is (ADR-0132: no mixed-language screens) and this answers false so the caller can say the choice is saved for later.
export function chooseLocale(code: string): boolean {
    const match = matchTag(code);
    if (!match || !ACTIVE_LOCALES.includes(match)) return false;
    current = createTranslator(match, CATALOGS);
    return true;
}

export const getLocale = (): LocaleCode => current.locale;
export const formatNumber = (value: number, decimals?: number): string => numberText(current.locale, value, decimals);
export const formatCurrency = (value: number, currency: string): string => currencyText(current.locale, value, currency);
export const formatLocale = (english?: string): string | undefined => current.locale === 'en' ? english : current.locale;
export const isRtlLocale = (): boolean => isRtl(current.locale);
export const t = (key: string, vars?: Vars): string => current.t(key, vars);
export const plural = (key: string, count: number, vars?: Vars): string => current.plural(key, count, vars);

export * from './locales';
export { deviceLanguageTags, resolveActive, splitSlots, type SlotPiece } from './device';
export { createTranslator, fill } from './translate';
export { rawText } from './translate';
