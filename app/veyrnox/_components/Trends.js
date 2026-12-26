import { publicTemplateCards } from '../../../lib/clientTemplates.js';
import { DECEMBER_TREND_RECORDS } from '../_lib/decemberTrendRecords.js';
import { trendPreviews } from '../_lib/trendPreviews.js';
import { TrendGallery } from './TrendGallery';

// Keep the prompt registry server-side and respect both template publication gates.
export function Trends({ initialTrend } = {}) {
  const cards = publicTemplateCards().map(card => ({
    ...card, fresh: Object.hasOwn(DECEMBER_TREND_RECORDS, card.id),
  }));
  return <TrendGallery cards={cards} previews={trendPreviews} initialTrend={initialTrend} />;
}
