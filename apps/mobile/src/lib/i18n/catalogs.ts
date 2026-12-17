import en from './messages/en';
import composerByLocale from './messages/composer';
import agentStudiosByLocale from './messages/agentStudios';
import { USER_GUIDE_ENGLISH } from './messages/userGuideEnglish';
import musicAlbumsByLocale from './messages/musicAlbums';
import musicDailyChallengeByLocale from './messages/musicDailyChallenge';
import musicVoicesByLocale from './messages/musicVoices';
import musicRemixByLocale from './messages/musicRemix';
import musicSourcesByLocale from './messages/musicSources';
import musicLyricistByLocale from './messages/musicLyricist';
import musicLyricAssistantByLocale from './messages/musicLyricAssistant';
import type { LocaleCode } from './locales';
import type { Catalogs, Messages } from './translate';
import { PHONE_ENGLISH } from './phoneEnglish';
import { MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS } from '../../../../../lib/i18n/musicStudioAssistantTranslations.mjs';

// Static requires are intentionally inside functions: Metro includes every locale,
// but only English and the selected locale are evaluated before first paint.
export const CATALOG_LOADERS = {
    es: { app: () => ({ ...require('./messages/app/es').default, ...musicAlbumsByLocale.es, ...musicDailyChallengeByLocale.es, ...musicVoicesByLocale.es, ...musicRemixByLocale.es, ...musicSourcesByLocale.es, ...musicLyricistByLocale.es, ...musicLyricAssistantByLocale.es, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.es, ...composerByLocale.es, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/es').default },
    zh: { app: () => ({ ...require('./messages/app/zh').default, ...musicAlbumsByLocale.zh, ...musicDailyChallengeByLocale.zh, ...musicVoicesByLocale.zh, ...musicRemixByLocale.zh, ...musicSourcesByLocale.zh, ...musicLyricistByLocale.zh, ...musicLyricAssistantByLocale.zh, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.zh, ...composerByLocale.zh, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/zh').default },
    hi: { app: () => ({ ...require('./messages/app/hi').default, ...musicAlbumsByLocale.hi, ...musicDailyChallengeByLocale.hi, ...musicVoicesByLocale.hi, ...musicRemixByLocale.hi, ...musicSourcesByLocale.hi, ...musicLyricistByLocale.hi, ...musicLyricAssistantByLocale.hi, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.hi, ...composerByLocale.hi, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/hi').default },
    ar: { app: () => ({ ...require('./messages/app/ar').default, ...musicAlbumsByLocale.ar, ...musicDailyChallengeByLocale.ar, ...musicVoicesByLocale.ar, ...musicRemixByLocale.ar, ...musicSourcesByLocale.ar, ...musicLyricistByLocale.ar, ...musicLyricAssistantByLocale.ar, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.ar, ...composerByLocale.ar, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/ar').default },
    fr: { app: () => ({ ...require('./messages/app/fr').default, ...musicAlbumsByLocale.fr, ...musicDailyChallengeByLocale.fr, ...musicVoicesByLocale.fr, ...musicRemixByLocale.fr, ...musicSourcesByLocale.fr, ...musicLyricistByLocale.fr, ...musicLyricAssistantByLocale.fr, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.fr, ...composerByLocale.fr, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/fr').default },
    pt: { app: () => ({ ...require('./messages/app/pt').default, ...musicAlbumsByLocale.pt, ...musicDailyChallengeByLocale.pt, ...musicVoicesByLocale.pt, ...musicRemixByLocale.pt, ...musicSourcesByLocale.pt, ...musicLyricistByLocale.pt, ...musicLyricAssistantByLocale.pt, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.pt, ...composerByLocale.pt, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/pt').default },
    ru: { app: () => ({ ...require('./messages/app/ru').default, ...musicAlbumsByLocale.ru, ...musicDailyChallengeByLocale.ru, ...musicVoicesByLocale.ru, ...musicRemixByLocale.ru, ...musicSourcesByLocale.ru, ...musicLyricistByLocale.ru, ...musicLyricAssistantByLocale.ru, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.ru, ...composerByLocale.ru, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/ru').default },
    ja: { app: () => ({ ...require('./messages/app/ja').default, ...musicAlbumsByLocale.ja, ...musicDailyChallengeByLocale.ja, ...musicVoicesByLocale.ja, ...musicRemixByLocale.ja, ...musicSourcesByLocale.ja, ...musicLyricistByLocale.ja, ...musicLyricAssistantByLocale.ja, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.ja, ...composerByLocale.ja, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/ja').default },
    de: { app: () => ({ ...require('./messages/app/de').default, ...musicAlbumsByLocale.de, ...musicDailyChallengeByLocale.de, ...musicVoicesByLocale.de, ...musicRemixByLocale.de, ...musicSourcesByLocale.de, ...musicLyricistByLocale.de, ...musicLyricAssistantByLocale.de, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.de, ...composerByLocale.de, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/de').default },
    ko: { app: () => ({ ...require('./messages/app/ko').default, ...musicAlbumsByLocale.ko, ...musicDailyChallengeByLocale.ko, ...musicVoicesByLocale.ko, ...musicRemixByLocale.ko, ...musicSourcesByLocale.ko, ...musicLyricistByLocale.ko, ...musicLyricAssistantByLocale.ko, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.ko, ...composerByLocale.ko, ...USER_GUIDE_ENGLISH }), web: () => require('./messages/ko').default },
} satisfies Record<Exclude<LocaleCode, 'en'>, { app(): Messages; web(): Messages }>;

type TranslatedLocale = keyof typeof CATALOG_LOADERS;
// The phone's own wording is laid over the English it may not edit in place (see phoneEnglish.ts).
const merged: Partial<Record<LocaleCode, Messages>> = { en: { ...en, ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS.en, ...musicSourcesByLocale.en } };
merged.en = { ...merged.en!, ...PHONE_ENGLISH };
// A value that is still the website's English was never translated, so it gets the phone's English too.
const untranslated = (catalog: Messages): Messages =>
    Object.fromEntries(Object.entries(PHONE_ENGLISH).filter(([key]) => catalog[key] === (en as Messages)[key]));
export const WEB_CATALOGS: Catalogs = {};
export const APP_CATALOGS = {} as Readonly<Record<TranslatedLocale, Messages>>;
export const CATALOGS: Catalogs = { en: merged.en! };

export function loadCatalog(locale: LocaleCode): Messages {
    if (!merged[locale]) {
        // Website keys always win; generated catalogs remain byte-for-byte copies.
        const catalog: Messages = { ...APP_CATALOGS[locale as TranslatedLocale], ...WEB_CATALOGS[locale] };
        merged[locale] = { ...catalog, ...untranslated(catalog) };
    }
    return merged[locale]!;
}

// Enumerable getters preserve both direct access and the full-catalog review tools.
// Listing keys does not load a catalog; reading a value does.
for (const locale of Object.keys(CATALOG_LOADERS) as TranslatedLocale[]) {
    Object.defineProperty(WEB_CATALOGS, locale, { enumerable: true, get: CATALOG_LOADERS[locale].web });
    Object.defineProperty(APP_CATALOGS, locale, { enumerable: true, get: () => ({ ...CATALOG_LOADERS[locale].app(), ...agentStudiosByLocale[locale] }) });
    Object.defineProperty(CATALOGS, locale, { enumerable: true, get: () => loadCatalog(locale) });
}
