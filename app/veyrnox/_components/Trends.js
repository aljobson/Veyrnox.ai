import { trendCards } from '../../../lib/trendCards.js';
import trendPreviews from '../_lib/trendPreviews.json' with { type: 'json' };
import { TrendGallery } from './TrendGallery';

// Keep the prompt registry server-side and respect both template publication gates.
export function Trends({ initialTrend } = {}) {
  return <TrendGallery cards={trendCards()} previews={trendPreviews} initialTrend={initialTrend} />;
}
