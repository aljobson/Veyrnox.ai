import { plural, setLocaleFromDevice, t } from '../src/lib/i18n';

const label = (edge: 'start' | 'end', seconds: number) => t(`musicSectionActions.${edge}`, { seconds: plural('form.seconds', seconds) });

afterEach(() => { setLocaleFromDevice(['en']); });

test('one second is singular and other values are plural in English', () => {
    setLocaleFromDevice(['en']);
    expect(label('end', 1)).toBe('End: 1 second');
    expect(label('start', 0)).toBe('Start: 0 seconds');
    expect(label('end', 1.5)).toBe('End: 1.5 seconds');
});

test('every locale shows the number with its own unit, for each plural category', () => {
    for (const tag of ['de', 'es', 'fr', 'pt', 'ru', 'ar', 'hi', 'ja', 'ko', 'zh']) {
        setLocaleFromDevice([tag]);
        for (const n of [0, 1, 2, 5, 11, 1.5]) {
            const unit = plural('form.seconds', n);
            const text = label('end', n);
            // Decimal separators are locale-formatted (German writes 1,5), so compare digits only.
            expect(unit.replace(/\D/g, '')).toBe(String(n).replace('.', ''));
            expect(unit).not.toMatch(/\{|seconds?\b/);
            expect(text).toContain(unit);
            expect(text).not.toContain('{');
        }
    }
});

test('languages with several plural forms pick the right one', () => {
    setLocaleFromDevice(['de']);
    expect(label('end', 1)).toBe('Ende: 1 Sekunde');
    expect(label('end', 2)).toBe('Ende: 2 Sekunden');
    setLocaleFromDevice(['ru']);
    expect(label('end', 1)).toBe('Конец: 1 секунда');
    expect(label('end', 2)).toBe('Конец: 2 секунды');
    expect(label('end', 5)).toBe('Конец: 5 секунд');
    setLocaleFromDevice(['ar']);
    expect(plural('form.seconds', 2)).toContain('ثانيتان');
    expect(plural('form.seconds', 5)).toContain('ثوانٍ');
});
