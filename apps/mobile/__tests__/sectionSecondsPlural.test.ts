import { plural, setLocaleFromDevice, t } from '../src/lib/i18n';

const label = (edge: 'start' | 'end', seconds: number) => t(`musicSectionActions.${edge}`, { seconds: plural('form.seconds', seconds) });

afterEach(() => { setLocaleFromDevice(['en']); });

test('one second is singular and other values are plural in English', () => {
    setLocaleFromDevice(['en']);
    expect(label('end', 1)).toBe('End: 1 second');
    expect(label('start', 0)).toBe('Start: 0 seconds');
    expect(label('end', 1.5)).toBe('End: 1.5 seconds');
});

test('every locale still carries the duration after the unit moved into the plural', () => {
    for (const tag of ['de', 'es', 'fr', 'pt', 'ru', 'ar', 'hi', 'ja', 'ko', 'zh']) {
        setLocaleFromDevice([tag]);
        const text = label('end', 1);
        expect(text).not.toMatch(/\{|seconds/);
        expect(text.length).toBeGreaterThan(3);
    }
    setLocaleFromDevice(['de']);
    expect(label('end', 1)).toBe('Ende: 1 Sekunde');
});
