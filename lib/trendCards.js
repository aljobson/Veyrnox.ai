import { publicTemplateCards } from './clientTemplates.js';
import records from '../app/veyrnox/_lib/decemberTrendRecords.json' with { type: 'json' };

// The tile uses the resolved clip. Its original lookup key can contain
// source names and must stay out of the serialized page.
export function trendCards() {
  return publicTemplateCards().map(({ clipKey, ...card }) => ({
    ...card, fresh: Object.hasOwn(records, card.id),
  }));
}
