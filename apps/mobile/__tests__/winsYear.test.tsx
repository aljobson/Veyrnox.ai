import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import YourWinsScreen from '../src/app/(app)/wins';
import { t } from '../src/lib/i18n';
import {
    barShare,
    biggestSpend,
    biggestWeek,
    busiestDay,
    dayMetrics,
    favouriteModel,
    networkRows,
    openingDay,
    winsDays,
    winsHighlights,
} from '../src/lib/winsYear';
import type { YourWins } from '../src/lib/yourWins';

let mockData: YourWins | null = null;
jest.mock('../src/components/wins/LatestCreations', () => ({ LatestCreations: () => null }));
jest.mock('../src/lib/useYourWins', () => ({ useYourWins: () => ({ data: mockData, loading: false }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

const detailFixture = (overrides?: Partial<YourWins>): YourWins => ({
    ok: true,
    week_start: '2026-12-14T00:00:00Z',
    week: {
        creations: { total: 5, by_type: { image: 3, video: 2, audio: 0, other: 0 } },
        video_seconds: 32,
        credits_used: 40,
        posts: 2,
        views: null,
        editing: { projects_edited: 2, exports_rendered: 1, exported_ms: 45_000, pauses_trimmed_ms: null },
        by_model: [
            { model_id: 'flux-2-pro', name: 'Flux 2 Pro', kind: 'image', creations: 3, credits_net: 24 },
            { model_id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite', kind: 'video', creations: 2, credits_net: 46 },
            { model_id: 'other', name: 'Other', kind: 'other', creations: 1, credits_net: 5 },
        ],
        posts_by_network: [
            { network: 'instagram', posts: 2, first_at: '2026-12-15T10:00:00Z', last_at: '2026-12-18T12:00:00Z' },
            { network: 'tiktok', posts: 1, first_at: '2026-12-16T09:00:00Z', last_at: '2026-12-16T09:00:00Z' },
        ],
    },
    all: {
        creations: { total: 42, by_type: { image: 30, video: 7, audio: 4, other: 1 } },
        video_seconds: 125,
        credits_used: 280,
        posts: 12,
        views: { total: 900, networks: ['instagram'] },
        editing: { projects_edited: 6, exports_rendered: 4, exported_ms: 120_000, pauses_trimmed_ms: 9_000 },
        by_model: [
            { model_id: 'flux-2-pro', name: 'Flux 2 Pro', kind: 'image', creations: 25, credits_net: 200 },
            { model_id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite', kind: 'video', creations: 7, credits_net: 322 },
        ],
        posts_by_network: [
            { network: 'tiktok', posts: 9, first_at: '2026-08-01T10:00:00Z', last_at: '2026-12-18T12:00:00Z' },
            { network: 'instagram', posts: 6, first_at: '2026-07-15T10:00:00Z', last_at: '2026-12-17T12:00:00Z' },
        ],
    },
    daily: [
        { date: '2026-12-14', creations: 1, credits_net: 8, posts: 0 },
        { date: '2026-12-15', creations: 4, credits_net: 54, posts: 2 },
        { date: '2026-12-16', creations: 0, credits_net: 0, posts: 0 },
    ],
    milestones: [{ key: 'first_post', reached_at: '2026-07-15T10:00:00Z', progress: 1, target: 1 }],
    ...overrides,
});

let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    mockData = detailFixture();
});
afterEach(async () => { await act(async () => root.unmount()); });

const byTestId = (id: string) => root.container.queryAll(n => n.props.testID === id);
const textOf = (node: { children: unknown[] }): string =>
    node.children.map(c => (typeof c === 'string' || typeof c === 'number' ? String(c) : textOf(c as { children: unknown[] }))).join(' ');

describe('winsYear helpers', () => {
    test('computes highlights, timeline metrics, spend suppression, and network ordering without turning null into 0', () => {
        const data = detailFixture();
        const days = winsDays(data.daily);
        expect(dayMetrics(days)).toEqual(['creations', 'credits_net', 'posts']);
        expect(openingDay(days)).toBe('2026-12-15');
        expect(barShare(days, 'creations', 4)).toBe(1);
        expect(barShare(days, 'creations', null)).toBe(0);
        expect(busiestDay(data.daily)?.date).toBe('2026-12-15');
        expect(biggestWeek(data.daily)).toEqual({ monday: '2026-12-14', creations: 5 });

        expect(favouriteModel(data.all.by_model)?.name).toBe('Flux 2 Pro');
        expect(biggestSpend(data.all.by_model)?.name).toBe('Veo 3.1 Lite');
        // If "other" spent more than any named model, biggestSpend is suppressed.
        expect(biggestSpend([
            { model_id: 'flux-2-pro', name: 'Flux 2 Pro', kind: 'image', creations: 5, credits_net: 40 },
            { model_id: 'other', name: 'Other', kind: 'other', creations: 3, credits_net: 100 },
        ])).toBeNull();

        expect(networkRows(undefined)).toBeNull();
        expect(networkRows(data.all.posts_by_network)?.map(r => r.network)).toEqual(['tiktok', 'instagram']);
        const highlights = winsHighlights(data);
        expect(highlights.map(h => h.key)).toEqual(['favourite', 'biggestSpend', 'biggestWeek', 'busiestDay', 'firstOn', 'firstOn']);
    });
});

describe('YourWinsScreen year-in-review layout', () => {
    test('renders highlights, interactive timeline, models, editing (preserving null as Not measured), and posts by network', async () => {
        await act(async () => root.render(<YourWinsScreen />));
        expect(byTestId('wins-highlights')).toHaveLength(1);
        expect(textOf(byTestId('wins-highlights')[0])).toContain('Flux 2 Pro');
        expect(textOf(byTestId('wins-highlights')[0])).toContain('Veo 3.1 Lite');

        // Timeline switches metric and day.
        expect(byTestId('wins-timeline')).toHaveLength(1);
        await act(async () => { byTestId('wins-metric-credits_net')[0].props.onClick({ nativeEvent: {} }); });
        await act(async () => { byTestId('wins-day-2026-12-16')[0].props.onClick({ nativeEvent: {} }); });
        expect(textOf(byTestId('wins-day-detail')[0])).toContain(t('wins.noDay'));

        // Models section shows Other models label.
        expect(byTestId('wins-models')).toHaveLength(1);
        expect(textOf(byTestId('wins-models')[0])).toContain(t('wins.otherModels'));

        // Editing keeps null pauses_trimmed_ms as Not measured (never 0).
        expect(byTestId('wins-editing')).toHaveLength(1);
        expect(textOf(byTestId('wins-editing')[0])).toContain(t('wins.notMeasured'));
        expect(textOf(byTestId('wins-editing')[0])).toContain(t('wins.notMeasuredYet'));

        // Posts by network includes cross-post note and never sums rows to replace headline.
        expect(byTestId('wins-social')).toHaveLength(1);
        expect(textOf(byTestId('wins-social')[0])).toContain('instagram');
        expect(textOf(byTestId('wins-social')[0])).toContain('tiktok');
        expect(textOf(byTestId('wins-social')[0])).toContain(t('wins.socialNote'));
    });

    test('tolerates absent posts_by_network as unavailable and empty array as empty', async () => {
        const base = detailFixture();
        mockData = { ...base, week: { ...base.week, posts_by_network: undefined } };
        await act(async () => root.render(<YourWinsScreen />));
        expect(textOf(byTestId('wins-social')[0])).toContain(t('wins.socialUnavailable'));

        mockData = { ...base, week: { ...base.week, posts_by_network: [] } };
        await act(async () => root.render(<YourWinsScreen />));
        expect(textOf(byTestId('wins-social')[0])).toContain(t('wins.socialEmpty'));
    });
});
