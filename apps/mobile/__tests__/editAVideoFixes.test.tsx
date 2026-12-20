import { act } from 'react';
import { createRoot } from 'test-renderer';
import { ApiError, type ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { pollSpeech, speechMessage, SPEECH_POLL_TIMEOUT_MS, SPEECH_START_TIMEOUT_MS } from '../src/lib/speechAnalysis';
import { BestCutProgressCard } from '../src/components/editor/BestCutProgressCard';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { t } from '../src/lib/i18n';

jest.mock('../src/components/editor/EditorPlayback', () => ({ PlaybackPreview: () => null }));
jest.mock('../src/lib/safeArea', () => ({ useOptionalSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

describe('Edit a Video fixes: Smart Cut stall & Local Export defaults', () => {
    beforeEach(async () => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
        jest.useFakeTimers();
        resetCacheUser();
        await bindCacheUser('edit-fix-user');
    });

    afterEach(() => {
        jest.useRealTimers();
        resetCacheUser();
    });

    test('Smart Cut speech start and poll timeouts are bounded and produce a clear timeout error instead of hanging', async () => {
        expect(SPEECH_START_TIMEOUT_MS).toBe(45_000);
        expect(SPEECH_POLL_TIMEOUT_MS).toBe(90_000);

        const api = {
            request: jest.fn(async () => ({ id: 's1', status: 'queued', progress: 'transcribing' })),
        } as unknown as ApiClient;
        const controller = new AbortController();
        const ticks: string[] = [];

        const promise = pollSpeech(api, 'key-1', 'edit-fix-user', controller.signal, p => ticks.push(p));
        const caught = promise.catch(err => err);

        await jest.advanceTimersByTimeAsync(SPEECH_POLL_TIMEOUT_MS + 1_000);
        const error = await caught;
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).code).toBe('poll_timeout');
        expect(speechMessage(error)).toBe(t('editorSpeech.timeout'));
        expect(ticks.length).toBeGreaterThan(0);
    });

    test('BestCutProgressCard caps ready creep at 10% and surfaces slow-job timeout notice after 45s', async () => {
        const root = createRoot();
        const api = { request: jest.fn() } as unknown as ApiClient;
        await act(async () => {
            root.render(
                <BestCutProgressCard
                    progress={{ phase: 'ready', index: 0, fraction: 0, refunded: 0 }}
                    api={api}
                    frameStore={createFrameStore()}
                    localMediaUris={{}}
                    notifyWhenReady={false}
                    onEnableNotifications={() => {}}
                    onPauseAddNotes={() => {}}
                    onCancel={() => {}}
                />,
            );
        });

        await act(async () => { jest.advanceTimersByTime(46_000); });
        const pct = root.container.queryAll(n => n.props.testID === 'best-cut-progress-percent')[0];
        expect(pct.props.children.join('')).toBe('10%');

        const texts = root.container.queryAll(n => typeof n.props.children === 'string').map(n => n.props.children);
        expect(texts).toContain(t('editorSpeech.timeout'));

        await act(async () => root.unmount());
    });
});
