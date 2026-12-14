import { act } from 'react';
import * as RN from 'react-native';
import { createRoot } from 'test-renderer';
import type { CatalogModel } from '../src/lib/media';
import { parseStudioDrafts } from '../src/lib/studioSkills';
import { nearestAspect, parseRatio } from '../src/lib/templateHandoff';
import { optionsFor } from '../src/lib/createOptions';
import { DraftCards } from '../src/components/chat/DraftCards';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

void [RN.View, RN.Text, RN.Pressable];

const shaped: CatalogModel = {
    id: 'img-a', name: 'Image A', modality: 'text-to-image', credits: 3, gated: false, durations: [],
    capabilities: { inputs: { prompt: {}, aspect_ratio: { values: ['16:9', '1:1', '9:16'] } } },
};
const shapeless: CatalogModel = { ...shaped, id: 'img-b', name: 'Image B', capabilities: { inputs: { prompt: {} } } };
const block = (draft: Record<string, unknown>) => ['Here it is.', '```studio', JSON.stringify(draft), '```'].join('\n');
const draftOf = (draft: Record<string, unknown>) => parseStudioDrafts(block({ model: 'img-a', prompt: 'A red fox', ...draft }), [shaped, shapeless]);

async function open(draft: Record<string, unknown>) {
    const root = createRoot();
    await act(async () => root.render(<DraftCards drafts={draftOf(draft)} />));
    const card = root.container.queryAll(node => node.props.accessibilityRole === 'button')[0];
    await act(async () => card.props.onClick({ nativeEvent: {} }));
    await act(async () => root.unmount());
    expect(mockPush).toHaveBeenCalledTimes(1);
    return mockPush.mock.calls[0][0].params as Record<string, string>;
}

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; mockPush.mockClear(); });

describe('the picture shape Chat suggests', () => {
    test('a square suggestion opens Create as a square', async () => {
        const params = await open({ aspect: '1:1' });
        expect(params).toEqual({ modelId: 'img-a', prompt: 'A red fox', aspect: '1:1' });
        // Create reads the link this way, so the square is what it selects.
        expect(nearestAspect(parseRatio(params.aspect), optionsFor(shaped).aspects)).toBe('1:1');
    });
    test.each([['4:3'], ['square'], ['0:0'], ['1:1 '], [''], [1], [null], [['1:1']], [{ w: 1 }]])('a shape the model does not offer is dropped: %p', async aspect => {
        expect(await open({ aspect })).toEqual({ modelId: 'img-a', prompt: 'A red fox' });
    });
    test('a model without shapes keeps its draft and gets no shape', async () => {
        expect(await open({ model: 'img-b', aspect: '1:1' })).toEqual({ modelId: 'img-b', prompt: 'A red fox' });
    });
    test('a draft without a shape opens as before', async () => {
        expect(await open({})).toEqual({ modelId: 'img-a', prompt: 'A red fox' });
    });
});
