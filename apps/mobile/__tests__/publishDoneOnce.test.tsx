import { act } from 'react';
import { createRoot } from 'test-renderer';
import Posts from '../src/app/(app)/publish/posts';

let mockParams: { done?: string } = {};
const mockCelebrate = jest.fn();
const mockRouter = { push: jest.fn(), setParams: jest.fn((next: { done?: string }) => { mockParams = { ...mockParams, ...next }; }) };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]), useLocalSearchParams: () => mockParams, useRouter: () => mockRouter }));
jest.mock('../src/lib/veyMotion', () => ({ celebrateMoment: (title: string) => mockCelebrate(title) }));
jest.mock('../src/lib/usePublishApi', () => { const api = {}; return { usePublishApi: () => api }; });
jest.mock('../src/lib/publish', () => ({ fetchPosts: async () => [], mergePage: jest.fn(), postStatusLabel: String, publishErrorMessage: String }));
jest.mock('../src/components/JobThumb', () => ({ useAssetLinks: () => ({}) }));
jest.mock('../src/components/CreationThumbs', () => ({ PostThumb: () => null }));
jest.mock('../src/components/HeaderAction', () => ({ HeaderAction: () => null }));
jest.mock('../src/components/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('../src/components/publish/LoadError', () => ({ LoadError: () => null }));
jest.mock('../src/components/publish/NetworkLogo', () => ({ NetworkLogo: () => null }));

async function visit() {
    const root = createRoot();
    await act(async () => root.render(<Posts />));
    const banners = root.container.queryAll((n) => n.props.accessibilityRole === 'alert').length;
    await act(async () => root.unmount());
    return banners;
}
test('a scheduled post is celebrated once, and not again when the screen is reopened', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockParams = { done: 'scheduled' };
    expect(await visit()).toBeGreaterThan(0);
    expect(mockCelebrate).toHaveBeenCalledTimes(1);
    expect(await visit()).toBe(0);
    expect(mockCelebrate).toHaveBeenCalledTimes(1);
});
