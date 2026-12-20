import { type CatalogModel } from '../src/lib/media';
import { limitText, musicVideoCatalogModels, musicVideoPromptMax, textProblem } from '../src/lib/music/video/shared';

const videoModel = (id: string, name: string, credits: number, max: number): CatalogModel => ({
    id,
    name,
    modality: 'text-to-video',
    credits,
    gated: false,
    durations: [5],
    capabilities: { inputs: { prompt: { max } } },
});

const CATALOG: readonly CatalogModel[] = [
    videoModel('veo-3.1-lite-kie', 'Veo 3.1 Lite (8s)', 23, 3500),
    videoModel('veo-3.1-fast-kie', 'Veo 3.1 Fast (8s)', 45, 3500),
    videoModel('hailuo-02-kie', 'MiniMax Hailuo 02', 47, 1500),
    videoModel('kling-2.6-pro-kie', 'Kling 2.6 Pro', 83, 2500),
    videoModel('wan-2.5-kie', 'Wan 2.5', 93, 800),
    videoModel('seedance-2.0-fast', 'Seedance 2.0 (Fast)', 101, 30000),
    videoModel('magi-2', 'MAGI-2', 128, 15000),
];

describe('AI Music Video per-model prompt limit parity with Create a Video', () => {
    test('each model gets the exact Create a Video prompt.max limit (no 280 cap)', () => {
        const offered = musicVideoCatalogModels(CATALOG);
        const expected: Record<string, number> = {
            'veo-3.1-lite-kie': 3500,
            'veo-3.1-fast-kie': 3500,
            'hailuo-02-kie': 1500,
            'kling-2.6-pro-kie': 2500,
            'wan-2.5-kie': 800,
            'seedance-2.0-fast': 30000,
            'magi-2': 15000,
        };
        for (const [id, max] of Object.entries(expected)) {
            const opt = offered.find(m => m.id === id);
            expect(opt).toBeDefined();
            expect(musicVideoPromptMax(opt!, CATALOG)).toBe(max);
        }
    });

    test('a 300-character prompt is accepted without truncation for every model where Create a Video accepts it', () => {
        const prompt300 = 'Cinematic camera glide over neon rain-soaked rooftops at dusk. '.repeat(5).slice(0, 300);
        expect([...prompt300].length).toBe(300);

        for (const m of musicVideoCatalogModels(CATALOG)) {
            const max = musicVideoPromptMax(m, CATALOG);
            expect(max).toBeGreaterThanOrEqual(300);
            const cut = limitText(prompt300, max);
            expect(cut.cut).toBe(false);
            expect(cut.text).toBe(prompt300);
            expect(textProblem(cut.text, max)).toBeNull();
        }
    });
});
