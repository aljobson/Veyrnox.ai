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
        expect(SPEECH_POLL_TIMEOUT_MS).toBe(180_000);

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

    test('Smart Cut shows real status at 45s and never estimates a percentage', async () => {
        const root = createRoot();
        const checkStatus = jest.fn();
        const api = { request: jest.fn() } as unknown as ApiClient;
        await act(async () => {
            root.render(
                <BestCutProgressCard
                    progress={{ phase: 'transcribing', stage: 'queued', checkStatus, index: 0, fraction: 0.94, refunded: 0 }}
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

        const texts = () => root.container.queryAll(n => typeof n.props.children === 'string').map(n => n.props.children);
        await act(async () => { jest.advanceTimersByTime(44_000); });
        expect(texts()).not.toContain(t('bestCut.stillWorking'));
        await act(async () => { jest.advanceTimersByTime(1_000); });
        expect(texts()).toContain(t('editorSpeech.queued'));
        expect(texts()).toContain(t('bestCut.stillWorking'));
        expect(texts()).not.toContain(t('editorSpeech.timeout'));
        expect(texts().join(' ')).not.toMatch(/%/);
        const button = root.container.queryAll(n => n.props.accessibilityLabel === t('editorSpeech.checkStatus') && !!n.props.onClick)[0];
        await act(async () => button.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
        expect(checkStatus).toHaveBeenCalledTimes(1);
        expect(api.request).not.toHaveBeenCalled();
        await act(async () => root.unmount());
    });

    test('Check status wakes one existing owner read without resubmitting or duplicating requests', async () => {
        const request = jest.fn().mockResolvedValueOnce({ id: 's1', status: 'queued' })
            .mockResolvedValueOnce({ id: 's1', status: 'completed', speech: false });
        const control: { wake?: () => void } = {};
        const pending = pollSpeech({ request } as unknown as ApiClient, 'same-key', 'edit-fix-user',
            new AbortController().signal, jest.fn(), { control });
        await jest.advanceTimersByTimeAsync(0);
        expect(request).toHaveBeenCalledTimes(1);
        control.wake?.();
        control.wake?.();
        await jest.advanceTimersByTimeAsync(0);
        expect(request).toHaveBeenCalledTimes(2);
        await expect(pending).resolves.toMatchObject({ status: 'completed' });
        for (const [path, options] of request.mock.calls) {
            expect(path).toMatch(/by-key\/same-key$/);
            expect(options.method ?? 'GET').toBe('GET');
        }
        expect(control.wake).toBeUndefined();
    });
});
