declare const require: (id: string) => any;
declare const __dirname: string;
const { readFileSync } = require('fs');
const { join } = require('path');
const read = (file: string): string => readFileSync(join(__dirname, '..', 'src', 'lib', file), 'utf8');
const summary = (file: string): string => /["']editor\.privacySummary["']: ["']([^"']+)["']/.exec(read(file))?.[1] ?? '';

test('the editor privacy notice says what the app does: analytics follow the person\'s choice and replay is off', () => {
    expect(summary('i18n/messages/en/editor.ts')).toBe('App analytics run only if you allow them. Session replay is off. Crash reports are separate.');
    expect(read('analytics/client.ts')).toContain("isAnalyticsEnabled() && getAnalyticsChoice() === 'granted'");
    expect(read('analytics/client.ts')).toContain('enableSessionReplay: false');
});

// The word for "allow" in each language: the old text said analytics were off for everyone.
test.each([['ar', 'سمحت'], ['de', 'erlaubst'], ['es', 'permites'], ['fr', 'autorisez'], ['hi', 'अनुमति'], ['ja', '許可'], ['ko', '허용'], ['pt', 'permitir'], ['ru', 'разрешите'], ['zh', '允许']])('the %s notice says analytics need permission', (language, allow) => {
    expect(summary(`i18n/messages/app/${language}.ts`)).toContain(allow);
});
