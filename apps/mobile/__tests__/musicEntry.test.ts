declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (path: string, encoding: 'utf8') => string };
const path = require('path') as { join: (...parts: string[]) => string };

const read = (...parts: string[]) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

describe('Music entry', () => {
    test('opens the composer directly without an explanatory landing page', () => {
        const entry = read('src', 'app', '(app)', 'music', 'index.tsx');

        expect(entry).toContain('<Redirect href="/music/create" />');
        expect(entry).not.toContain('music.home.title');
        expect(entry).not.toContain('music.home.boundaryTitle');
    });

    test('puts the prompt before model and settings', () => {
        const composer = read('src', 'components', 'music', 'MusicCreateScreen.tsx');
        const formStart = composer.indexOf('<View style={styles.form}>');
        const prompt = composer.indexOf("t('music.create.direction')", formStart);
        const model = composer.indexOf("t('music.create.model')", formStart);

        expect(formStart).toBeGreaterThan(-1);
        expect(prompt).toBeGreaterThan(formStart);
        expect(model).toBeGreaterThan(prompt);
        expect(composer).not.toContain("t('music.create.eyebrow')");
        expect(composer).not.toContain("t('music.create.body')");
    });

    test('restores the complete song prompt controls', () => {
        const composer = read('src', 'components', 'music', 'MusicCreateScreen.tsx');

        for (const key of [
            'music.create.describe',
            'music.create.lyrics',
            'music.create.improve',
            'music.create.vocals',
            'music.create.auto',
            'music.create.style',
            'music.create.createSong',
            'music.create.attachAudio',
        ]) expect(composer).toContain(`t('${key}')`);
        expect(composer).toContain('DocumentPicker.getDocumentAsync');
    });

    test('opens AI Music Video in the image and audio creation model', () => {
        const create = read('src', 'app', '(app)', '(tabs)', 'create.tsx');

        expect(create).toContain("modelId: 'kling-avatar-v2'");
        expect(create).toContain("musicVideo: '1'");
        expect(create).not.toContain("label={t('create.goal.musicVideo')} hue=\"coral\" onPress={() => open('/music')}");
    });

    test('keeps the real Music Studio with instruments and MIDI separate from Smart Cut', () => {
        const menu = read('src', 'lib', 'menu.ts');
        const home = read('src', 'app', '(app)', '(tabs)', 'index.tsx');
        const studio = read('src', 'app', '(app)', 'beats', '[id].tsx');
        const midiPanel = read('src', 'components', 'beats', 'BeatMidiRecordPanel.tsx');
        const pianoTimeline = read('src', 'components', 'beats', 'BeatPianoTimeline.tsx');

        expect(menu).toContain("href: '/smart-cut'");
        expect(menu).toContain("href: '/beats'");
        expect(home).toContain('<StartOption href="/smart-cut"');
        expect(home).toContain('<StartOption href="/beats"');
        expect(studio).toContain('MusicInstrumentTray');
        expect(studio).toContain('BeatMidiRecordPanel');
        expect(midiPanel).toContain('BeatExternalMidiCapture');
        expect(pianoTimeline).toContain('BeatPianoRoll');
    });
});
