import { APP_CATALOGS } from '../src/lib/i18n';
import { arrange, fit, link, offers, pinch, type Board, type Tile } from '../src/lib/canvasV2';
import type { CatalogModel } from '../src/lib/media';
import { forestRelayExample, CANVAS_V2_EXAMPLE_ASSETS } from '../src/lib/canvasV2Examples.mjs';
import { parseCanvasV2 } from '../src/lib/canvasV2Graph.mjs';

const node = (id: string): Tile => ({ id, x: 0, y: 0, body: '', title: id, type: 'video' });
const board: Board = {
    version: 2,
    kind: 'blank',
    title: 'Test',
    updatedAt: 0,
    nodes: [node('a'), node('b'), node('c')],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
};
const model = (id: string, credits: number): CatalogModel => ({
    id,
    name: id,
    credits,
    gated: false,
    durations: [5],
    modality: 'text-to-video',
    capabilities: { inputs: { prompt: {} } },
});
const fast = model('veo-3.1-lite-kie', 45),
    slow = model('wan-2.5-kie', 23);

it('ranks measured speed before cost and quotes the current allowance', () => {
    const list = offers([slow, fast, { ...fast, gated: true }], 'video', [], {});
    expect(list.map((o) => o.price)).toEqual([45, 23]);
    expect(offers([fast], 'video', [], { [fast.id]: 1 })[0].price).toBe(0);
    expect(offers([fast], 'image', [], {})).toEqual([]);
});
it('does not silently lose a reference or submit a static demo file', () => {
    const input = { ...node('input'), media: { kind: 'image' as const, jobId: 'original' } };
    const accepts = { ...fast, capabilities: { ...fast.capabilities, media: { image: { required: true } } } };
    expect(offers([accepts], 'video', [], {})).toEqual([]);
    expect(offers([accepts, fast], 'video', [input], {})[0].assets).toEqual([{ assetId: 'original', slot: 'image' }]);
    expect(offers([accepts], 'video', [input, input], {})).toEqual([]);
    expect(offers([accepts], 'video', [node('empty')], {})).toEqual([]);
});
it('rejects self, duplicate and cyclic connections and lays out dependencies', () => {
    const first = link(board, 'a', 'b')!;
    expect(link(first, 'a', 'b')).toBeNull();
    expect(link(first, 'a', 'a')).toBeNull();
    const next = link(first, 'b', 'c')!;
    expect(link(next, 'c', 'a')).toBeNull();
    expect(arrange(next).nodes.map((n) => n.x)).toEqual([0, 384, 768]);
    expect(board.edges).toHaveLength(0);
});
it('fits the board with padding and pinches around the midpoint', () => {
    const v = fit(board.nodes, 400, 600);
    expect(v.x).toBeGreaterThanOrEqual(32);
    expect(pinch({ x: 0, y: 0, zoom: 1 }, 100, 200, 2)).toEqual({ x: -80, y: -160, zoom: 1.8 });
});

it('restores four Forest Relay nodes, their five edges and only approved local paths', () => {
    const b = forestRelayExample({ board: 'Forest Relay', film: '04 8s Multi-Shot Action Video' });
    expect(b.nodes.map((n) => n.id)).toEqual(['character-sheet', 'scene-a', 'scene-b', 'multi-shot-film']);
    expect(b.edges).toHaveLength(5);
    expect(b.nodes.every((n) => CANVAS_V2_EXAMPLE_ASSETS.includes(n.media!.staticSrc!))).toBe(true);
    expect(b.nodes[3].settings).toEqual({ aspect: '16:9', duration: 8, audio: true });
    expect(b.title).toBe('Forest Relay');
    expect(b.nodes[3].title).toBe('04 8s Multi-Shot Action Video');
    expect(b.nodes[3].body.match(/\d+–\d+ s/g)).toEqual(['0–2 s', '2–4 s', '4–6 s', '6–8 s']);
    const raw = {
        ...b,
        nodes: [
            {
                ...b.nodes[0],
                media: {
                    kind: 'image',
                    jobId: 'owned',
                    url: 'https://private.invalid',
                    staticSrc: 'https://private.invalid',
                },
                run: { state: 'submitting', idempotencyKey: 'same-request', confirmedCredits: 12 },
            },
        ],
    };
    const restored = parseCanvasV2(JSON.stringify(raw), { allowList: CANVAS_V2_EXAMPLE_ASSETS })!;
    expect(restored.nodes[0].media).toEqual({ kind: 'image', jobId: 'owned' });
    expect(restored.nodes[0].run).toEqual({ state: 'idle', idempotencyKey: 'same-request', confirmedCredits: 12 });
});

it('labels all four cards with the eight-second target in each translation', () => {
    const catalogs = Object.values(APP_CATALOGS) as Record<string, string>[];
    expect(catalogs).toHaveLength(10);
    for (const catalog of catalogs) {
        expect(catalog['canvas.characterSheet']).toMatch(/^01 /);
        expect(catalog['canvas.sceneA']).toMatch(/^02 /);
        expect(catalog['canvas.sceneB']).toMatch(/^03 /);
        expect(catalog['canvas.film']).toMatch(/^04 .*8/);
    }
});

it('matches the output length while quoting the catalog unit', () => {
    const lite = { ...fast, capabilities: { ...fast.capabilities, presentation: { fixedDurationLabel: '8s' } } };
    const mapped = { ...slow, capabilities: { ...slow.capabilities, presentation: { durationByOption: { '5': '8' } } } };
    const choices = offers([lite, slow, mapped], 'video', [], {}, 8);
    expect(choices.map(c => [c.clipSeconds, c.seconds, c.price])).toEqual(expect.arrayContaining([[8, 5, 45], [8, 5, 23], [5, 5, 23]]));
    expect(offers([lite], 'video', [], {}, 5)[0].clipSeconds).toBe(8);
});
