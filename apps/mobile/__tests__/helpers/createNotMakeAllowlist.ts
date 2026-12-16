// Exceptions to the "Create, never Make" guard (createNotMakeCopy.test.ts). Keep this as short as possible.
// Every entry needs a one-line reason. An entry that no longer matches anything fails the guard.

// English catalog keys whose text may still contain a form of "make".
export const CATALOG_ALLOWED: Readonly<Record<string, string>> = {
    'form.consent': 'Binding consent statement (ADR-0270, src/lib/i18n/binding.ts): its wording is asserted unchanged and needs an owner decision.',
    'oauth.video': 'Binding permission disclosure (ADR-0270), verbatim from the website catalog; it needs an owner decision and a website change.',
};

// Literals in code or data files under src that contain a form of "make" but are not app copy this branch may change.
// `is` matches the whole literal; `has` matches a part of it.
type Allowed = { file: string; reason: string } & ({ is: string } | { has: string });
export const SOURCE_ALLOWED: readonly Allowed[] = [
    { file: 'lib/studioSkills.ts', is: 'Make', reason: 'Skill group id, not text: the label is chat.skills.group.Make, which says "Create".' },
    { file: 'lib/firstResult.ts', is: 'made', reason: 'State id returned by firstResultState; never shown.' },
    { file: 'lib/explore.ts', is: 'making', reason: 'Kind id of the pick-up card; its text is explore.pickUp.making.' },
    { file: 'lib/firstProfile.ts', is: 'make', reason: 'Journey step id; its label is create.firstRun.journey.make, which says "Create".' },
    { file: 'lib/featureRegistry.ts', is: 'generate image video audio make', reason: 'Search keywords matched against what a person types; never shown.' },
    { file: 'lib/featureRegistry.ts', is: 'make generate song music', reason: 'Search keywords matched against what a person types; never shown.' },
    { file: 'lib/oddlings/cast.json', has: 'forecasts that almost make sense', reason: 'Generated from the website Oddlings cast (sync-oddlings-cast.mjs); a hand edit fails the drift test.' },
    { file: 'lib/oddlings/builder.json', has: 'makes the whole silhouette readable', reason: 'Generated from the website Oddlings builder (sync-oddlings-cast.mjs); a hand edit fails the drift test.' },
    { file: 'lib/oddlings/builder.json', has: 'made from domestic materials', reason: 'Generated from the website Oddlings builder (sync-oddlings-cast.mjs); a hand edit fails the drift test.' },
    { file: 'lib/oddlings/builder.json', has: 'made from receipt-like paper', reason: 'Generated from the website Oddlings builder (sync-oddlings-cast.mjs); a hand edit fails the drift test.' },
];

// Paths under src the guard does not read (a path is a directory or one file).
export const EXCLUDED_PATHS: readonly { path: string; reason: string }[] = [
    { path: 'lib/i18n/messages/', reason: 'Catalog files: English is checked through CATALOGS.en; other languages are not English text.' },
    { path: 'lib/i18n/review/', reason: 'Generated translation review reports; they quote catalog text that is checked at its source.' },
    { path: 'lib/legal/generated/', reason: 'Legal documents generated from the website (sync-web-legal.mjs); legal text is not changed here.' },
    { path: 'lib/oddlings/figureScript.ts', reason: 'Generated drawing script from the website (sync-oddlings-cast.mjs); code, not copy.' },
];
