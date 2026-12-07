import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asDraftSong } from '../../src/components/music/video/VideoSongStep';
import { buildProductionLook, buildStoryboard, songSinger } from '../../src/lib/music/video/shared';
import { createTranslator, rawText, LOCALE_CODES, CATALOGS } from '../../src/lib/i18n';

jest.mock('../../src/components/music/MusicPlayer', () => ({ MusicPlayer: () => null }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
const part = { startMs: 0, lengthSeconds: 15, aspect: '9:16' as const, durationMs: 60_000 };

test('the phone picks up the song singer and keeps it with the draft song', () => {
    const song = { id: 's', title: 'Harbour', version_id: 'v', audio_url: '/api/v1/jobs/11111111-1111-4111-8111-111111111111/asset' };
    expect(asDraftSong({ ...song, about: { style: 'folk, [Smart direction: Voice: Female vocal]', instrumental: false } })).toMatchObject({ singer: 'female' });
    expect(asDraftSong(song)).toMatchObject({ singer: null });
    expect(songSinger({ style: 'male vocals', instrumental: true })).toBeNull();
    expect(buildProductionLook({ mode: 'sing-story', character: '', look: 'Noir', singer: 'female' })).toContain('Same female singer each shot');
});

test('Sing + Story on the phone shows the singer, Story does not, in every language', () => {
    for (const code of LOCALE_CODES) {
        const tr = createTranslator(code, CATALOGS), words = (k: string, v?: Record<string, string | number>) => rawText(tr.t(k, v));
        const story = buildStoryboard(words, { lyrics: 'one\ntwo', part, mode: 'story' });
        const mixed = buildStoryboard(words, { lyrics: 'one\ntwo', part, mode: 'sing-story' });
        expect(mixed).not.toEqual(story);
        expect(mixed[1]).toBe(story[1]);
        for (const text of mixed) expect(text).not.toContain('app.music');
    }
});

test('the phone form rebuilds untouched boxes when the mode changes and sends the singer in the look', () => {
    const root = join(__dirname, '../../src');
    const hook = readFileSync(join(root, 'lib/music/video/useVideoForm.ts'), 'utf8');
    const screen = readFileSync(join(root, 'components/music/video/VideoForm.tsx'), 'utf8');
    expect(hook).toMatch(/const changeMode = \(value: MusicVideoMode\) =>/);
    expect(hook).toMatch(/mode: MusicVideoMode = 'story'/);
    expect(screen).toMatch(/buildProductionLook\(\{ mode: mvMode, character, look, singer: song\?\.singer \?\? null \}\)/);
    expect(screen).not.toMatch(/form\.setMvMode\(/);
});
