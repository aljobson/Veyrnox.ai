import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { firstRunPaywallNote } from '../src/lib/hardPaywallFirstRun';

const models = [{ id: 'm1', name: 'Model One', credits: 12 }, { id: 'm2', name: 'Two', credits: 0 }];

describe('first-run paywall note', () => {
    test('no kept words, or the switch off: nothing is added', () => {
        expect(firstRunPaywallNote({ enabled: true, keptModelId: null, models })).toEqual({ kind: 'none' });
        expect(firstRunPaywallNote({ enabled: false, keptModelId: 'm1', models })).toEqual({ kind: 'none' });
    });
    test('kept words and a catalog price: saved, with the catalog credits', () => {
        expect(firstRunPaywallNote({ enabled: true, keptModelId: 'm1', models })).toEqual({ kind: 'savedPrice', model: 'Model One', credits: 12 });
    });
    test('an unknown price is never quoted', () => {
        expect(firstRunPaywallNote({ enabled: true, keptModelId: 'm1', models: null })).toEqual({ kind: 'saved' });
        expect(firstRunPaywallNote({ enabled: true, keptModelId: 'gone', models })).toEqual({ kind: 'saved' });
        for (const credits of [0, -1, 1.5, Number.NaN, '12', null, undefined]) {
            expect(firstRunPaywallNote({ enabled: true, keptModelId: 'm1', models: [{ id: 'm1', name: 'M', credits: credits as never }] })).toEqual({ kind: 'saved' });
        }
    });
    test('English and all ten other locales carry both strings', () => {
        const root = join(__dirname, '../src/lib/i18n/messages');
        expect(readFileSync(join(root, 'en/credits.ts'), 'utf8')).toMatch(/credits\.hardPaywall\.firstRun\.saved'/);
        const dir = join(root, 'app');
        const files = readdirSync(dir).filter(name => name.endsWith('.ts'));
        expect(files).toHaveLength(10);
        for (const name of files) {
            const text = readFileSync(join(dir, name), 'utf8');
            expect(text).toContain('"credits.hardPaywall.firstRun.saved"');
            const line = text.split('\n').find(row => row.includes('"credits.hardPaywall.firstRun.savedPrice"')) ?? '';
            expect(line).toContain('{credits}');
            expect(line).toContain('{model}');
        }
    });
});

describe('kept words after a discard or send', () => {
    test('the paywall stops saying the words are saved once they are retired', async () => {
        const mod = require('../src/lib/signupDraft');
        mod.resetSignupArrival();
        mod.setSignupArrival('u1', 'm1');
        expect(mod.signupKeptModel('u1')).toBe('m1');
        await mod.retireSignupDraft('u1', () => true, undefined).catch(() => undefined);
        process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
        await mod.retireSignupDraft('u1', () => true);
        expect(mod.signupKeptModel('u1')).toBeNull();
        mod.setSignupArrival('u1', 'm2');
        expect(mod.signupKeptModel('u1')).toBe('m2');
        delete process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    });
});
