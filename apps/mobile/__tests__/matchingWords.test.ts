import { CATALOGS, LOCALE_CODES } from '../src/lib/i18n';

declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs'), path = require('path');
const MESSAGES = path.resolve(__dirname, '../../../lib/i18n/messages');

function webValue(file: string, key: string): string | undefined {
    const line = (fs.readFileSync(path.join(MESSAGES, file), 'utf8') as string).split('\n').find((row) => row.trim().slice(1).startsWith(`${key}'`) || row.trim().slice(1).startsWith(`${key}"`));
    return line?.match(/:\s*(['"])(.*)\1,?\s*$/)?.[2];
}

// The same action and the same page carry the same name on the website and in the app.
test.each(LOCALE_CODES)("%s uses the website's words for Create another and Pricing", (locale) => {
    const app = CATALOGS[locale] as Readonly<Record<string, string>>;
    const another = webValue(`app/${locale}/create-studio.mjs`, 'app.create.newGeneration');
    const pricing = webValue(`${locale}.mjs`, 'label.Pricing');
    expect(another).toBeTruthy();
    expect(pricing).toBeTruthy();
    expect(app['libraryCreate.newGeneration']).toBe(another);
    expect(app['libraryCreate.newNoCharge'].startsWith(`${another} — `)).toBe(true);
    expect([app['prc.title'], app['acct.pricing'], app['srch.s.pricing']]).toEqual([pricing, pricing, pricing]);
});
