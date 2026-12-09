// ADR-0270: review every expanded string, a conservative superset of fixed-width labels.
// No translation is shortened by this script. Run with --write after editing a catalog.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEnglishCatalog } from './sync-web-i18n.mjs';
import { MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS } from '../../../lib/i18n/musicStudioAssistantTranslations.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'i18n');
const en = readEnglishCatalog();
const sharedSource = readFileSync(join(root, 'messages', 'musicAlbums.ts'), 'utf8');
const musicAlbumsByLocale = new Function(sharedSource
    .replace('const musicAlbumsByLocale =', 'return')
    .replace(/ as const;\s*export default musicAlbumsByLocale;\s*$/, ';'))();
const dailyChallengeSource = readFileSync(join(root, 'messages', 'musicDailyChallenge.ts'), 'utf8');
const musicDailyChallengeByLocale = new Function(dailyChallengeSource
    .replace('const musicDailyChallengeByLocale =', 'return')
    .replace(/ as const;\s*export default musicDailyChallengeByLocale;\s*$/, ';'))();
const musicVoicesSource = readFileSync(join(root, 'messages', 'musicVoices.ts'), 'utf8');
const musicVoicesByLocale = new Function(musicVoicesSource
    .replace('const musicVoicesByLocale =', 'return')
    .replace(/ as const;\s*export default musicVoicesByLocale;\s*$/, ';'))();
const musicRemixSource = readFileSync(join(root, 'messages', 'musicRemix.ts'), 'utf8');
const musicRemixByLocale = new Function(musicRemixSource
    .replace('const musicRemixByLocale =', 'return')
    .replace(/ as const;\s*export default musicRemixByLocale;\s*$/, ';'))();
const musicSourcesSource = readFileSync(join(root, 'messages', 'musicSources.ts'), 'utf8');
const musicSourcesByLocale = new Function(musicSourcesSource
    .replace('const musicSourcesByLocale =', 'return')
    .replace(/ as const;\s*export default musicSourcesByLocale;\s*$/, ';'))();
const lyricistSource = readFileSync(join(root, 'messages', 'musicLyricist.ts'), 'utf8');
const musicLyricistByLocale = new Function(lyricistSource
    .replace(/^\/\/[^\n]*\n/, '')
    .replace('const musicLyricistByLocale =', 'return')
    .replace(/ as const;\s*export default musicLyricistByLocale;\s*$/, ';'))();
const lyricAssistantSource = readFileSync(join(root, 'messages', 'musicLyricAssistant.ts'), 'utf8');
const lyricAssistantKeys = new Function(`return [${lyricAssistantSource.match(/const keys = \[([\s\S]*?)\] as const;/)[1]}]`)();
const lyricAssistantValues = new Function(`return {${lyricAssistantSource.match(/const values:[\s\S]*?= \{([\s\S]*?)\n\};\n\nconst musicLyricAssistantByLocale/)[1]}}`)();
const musicLyricAssistantByLocale = Object.fromEntries(Object.entries(lyricAssistantValues).map(([locale, copy]) => [
    locale, Object.fromEntries(lyricAssistantKeys.map((key, index) => [key, copy[index]])),
]));
const agentStudiosSource = readFileSync(join(root, 'messages', 'agentStudios.ts'), 'utf8');
const agentStudiosByLocale = new Function(agentStudiosSource
    .replace(/ as const;/g, ';')
    .replace(/export default agentStudiosByLocale;\s*$/, 'return agentStudiosByLocale;'))();
const userGuideEnglish = Object.fromEntries(Object.entries(en)
    .filter(([key]) => key.startsWith('helpGuides.content.veyrnox-user-guide.')));
// Plural forms English lacks (few, many, two, zero) are reviewed against the English `.other` form, as
// __tests__/appTranslations.test.ts does; otherwise --write drops rows the test expects.
const bases = new Set(Object.keys(en).filter(key => key.endsWith('.one') && Object.hasOwn(en, key.slice(0, -4) + '.other')).map(key => key.slice(0, -4)));
const sourceFor = (key) => {
    if (en[key]) return en[key];
    const base = key.replace(/\.(zero|one|two|few|many|other)$/, '');
    return base !== key && bases.has(base) ? en[`${base}.other`] : undefined;
};
for (const file of readdirSync(join(root, 'messages', 'app')).filter(f => f.endsWith('.ts'))) {
    const locale = file.slice(0, -3);
    // App catalogs are data-only JSON objects with a TypeScript assertion.
    const source = readFileSync(join(root, 'messages', 'app', file), 'utf8');
    const app = JSON.parse(source.split('export default ')[1].replace(/ as const;\s*$/, '').replace(/,(\s*})\s*$/, '$1'));
    const webSource = readFileSync(join(root, 'messages', `${locale}.ts`), 'utf8');
    const web = new Function(webSource.replace(/ as const;/, ';').replace(/export default (\w+);/, 'return $1;'))();
    const catalog = { ...app, ...musicAlbumsByLocale[locale], ...musicDailyChallengeByLocale[locale],
        ...musicVoicesByLocale[locale], ...musicRemixByLocale[locale], ...musicSourcesByLocale[locale], ...musicLyricistByLocale[locale], ...musicLyricAssistantByLocale[locale],
        ...MUSIC_STUDIO_ASSISTANT_NATIVE_TRANSLATIONS[locale], ...agentStudiosByLocale[locale], ...userGuideEnglish, ...web };
    const rows = Object.entries(catalog).filter(([key, value]) => sourceFor(key) && [...value].length > [...sourceFor(key)].length * 1.6)
        .map(([key, value]) => ({ id: key, english: sourceFor(key), translation: value, ratio: Number(([...value].length / [...sourceFor(key)].length).toFixed(2)) }));
    const body = JSON.stringify(rows, null, 2) + '\n';
    const report = join(root, 'review', `${locale}-length.json`);
    if (process.argv.includes('--write')) writeFileSync(report, body);
    else if (readFileSync(report, 'utf8') !== body) throw Error(`Stale length review: ${locale}. Run node scripts/check-app-i18n.mjs --write`);
    console.log(`${locale}: ${rows.length} strings exceed 1.6x English; review ${report}`);
}
