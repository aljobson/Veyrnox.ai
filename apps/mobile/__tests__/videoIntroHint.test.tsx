import { act } from 'react';
import { createRoot } from 'test-renderer';
import { useVideoIntro } from '../src/components/create/useVideoIntro';
import { prepareVideo, videoHint, type IntroDraft } from '../src/lib/introDraft';

test('same-model hydration retains the consumed example and hint only for this account and model', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot();
    const draft: IntroDraft = { goal: 'video', choice: 'video', step: 3, preset: 'story', role: 'creator' };
    let current: ReturnType<typeof useVideoIntro>;
    function Probe({ owner, model, epoch }: { owner: string; model: string; epoch: number }) {
        current = useVideoIntro(owner, model, epoch);
        return null;
    }
    const show = (model: string, epoch: number, owner = 'A') => act(async () => { root.render(<Probe owner={owner} model={model} epoch={epoch} />); });
    try {
        prepareVideo('A', 'lite', draft);
        await show('lite', 1);
        expect(current).toEqual(videoHint(draft));
        await show('lite', 2);
        expect(current).toEqual(videoHint(draft));
        await show('fast', 2);
        expect(current).toBeNull();
        await show('lite', 2);
        expect(current).toBeNull();
        prepareVideo('A', 'fast', draft);
        await show('fast', 3);
        expect(current).toEqual(videoHint(draft));
        await show('fast', 4, 'B');
        expect(current).toBeNull();
    } finally { await act(async () => { root.unmount(); }); }
});
