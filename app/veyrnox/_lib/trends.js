// An adapted draft uses the framing of the user's photo. Its supported
// duration can differ from the runtime of the sample on the gallery card.
export function trendModel(item, models) {
  if (!item.promptLength || !item.draftSeconds) return null;
  const id = !item.adapted && item.draftSeconds === 10 ? 'seedance-2.0-photo-kie' : 'seedance-2.6-flash-photo';
  return models.find(model => model.id === id && model.kind === 'video' && !model.gated
    && model.takesPrompt && model.promptMax >= item.promptLength
    && model.durations.includes(item.draftSeconds) && (!model.aspects || model.aspects.includes(item.aspect))
    && model.media?.image?.required && (model.media.image.minFiles ?? 1) === 1
    && !Object.entries(model.media).some(([key, spec]) => key !== 'image' && spec.required));
}

export function trendDraft(item, model, prompt) {
  if (typeof prompt !== 'string' || prompt.length !== item.promptLength || !model || !trendModel(item, [model])) return null;
  return {
    model: model.id, prompt, durationSeconds: item.draftSeconds,
    aspect: model.aspects ? item.aspect : null,
  };
}

export function trendTags(card) {
  if (card.tags) return card.tags;
  const tags = [];
  if (card.fresh) tags.push('new');
  if (card.photo?.required || card.kind !== 'image') tags.push('featuring-you');
  const category = { FILM: 'movies', CINEMATIC: 'movies', ANIME: 'cartoons', ADS: 'products' }[card.category]
    || card.category.toLowerCase();
  tags.push(category);
  return tags;
}

export function matchesTrend(item, words) {
  const text = [item.name, ...item.tags].join(' ').replaceAll('-', ' ').toLowerCase();
  return words.every(word => text.includes(word));
}

// Keep useful results at the top even when there is no local Popular ranking.
// The source's popularity tags and likes describe its snapshot only.
export function browseTrends({ cards, previews, popularIds, category, kind, sort, ready, query, models }) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ranks = new Map(popularIds.map((id, index) => [id, index]));
  const matches = previews.filter(item => matchesTrend(item, words));
  const entries = [...cards, ...matches].filter(item => {
    if (kind !== 'all' && kind !== (item.kind || 'video')) return false;
    if (ready && item.tags && !trendModel(item, models)) return false;
    return category === 'all' || trendTags(item).includes(category)
      || (category === 'popular' && !item.tags && ranks.has(item.id));
  });

  function score(item) {
    if (sort === 'popular') {
      if (!item.tags && ranks.has(item.id)) return 1e9 - ranks.get(item.id);
      return item.likes || 0;
    }
    if (sort === 'new') return item.published || (item.fresh ? '2026-12-26' : '');
    if ((item.promptLength && !item.adapted) || item.fresh) return 3;
    if (!item.tags || item.playable) return 2;
    return 1;
  }
  const sorted = entries.sort((a, b) => {
    const left = score(a), right = score(b);
    return left === right ? 0 : left > right ? -1 : 1;
  });
  if (sort !== 'featured') return sorted;
  // Interleave photos, playable trends and tested templates in reading order.
  const photos = sorted.filter(item => !item.tags && item.kind === 'image');
  const videos = sorted.filter(item => item.tags);
  const tested = sorted.filter(item => !item.tags && item.kind !== 'image');
  const result = [];
  for (let i = 0; i < Math.max(photos.length, videos.length, tested.length); i++) {
    if (videos[i]) result.push(videos[i]);
    if (photos[i]) result.push(photos[i]);
    if (tested[i]) result.push(tested[i]);
  }
  return result;
}
