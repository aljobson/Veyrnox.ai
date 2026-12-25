// Specialist app groups for the Create workflow directory. Every entry points at a route that
// already exists: a tool resolved from the live Tools sections (so availability, flags and
// model checks stay owned by buildAllToolsSections) or a Motion template draft. No prices are
// shown; the destination page carries the live price.

const templateHref = id => '/app/templates?motion=' + encodeURIComponent(id) + '#motion-templates';

const tool = (id, key, label, needs = '') => ({ id, via: 'tool', key, label, needs });
const template = (id, label) => ({ id, via: 'template', href: templateHref(id), label });

export const SPECIALIST_GROUPS = Object.freeze([
  { id: 'specialist-video', slug: 'video', title: 'video', items: [
    tool('smart-cut', 'smartCut', 'trim'), tool('editor', 'editor', 'timeline'),
    tool('video-upscale', 'video-upscale', 'upscaleVideo', 'needsVideo'),
    tool('video-sound', 'video-sound', 'videoSound', 'needsVideo'),
    template('orbit', 'orbit'), template('push', 'push'), template('wipe', 'wipe'), template('zoom', 'zoom'),
  ] },
  { id: 'specialist-marketing', slug: 'marketing', title: 'marketing', items: [
    tool('ai-ad-clone', 'ai-ad-clone', 'adClone', 'needsPhoto'),
    template('creator-demo', 'creatorDemo'), template('three-points', 'threePoints'), template('solution', 'solution'),
    template('question', 'question'), template('first-look', 'firstLook'),
  ] },
  { id: 'specialist-commerce', slug: 'commerce', title: 'commerce', items: [
    tool('product-image-generator', 'product-image-generator', 'productImage', 'needsPhoto'),
    tool('product-video-generator', 'product-video-generator', 'productVideo', 'needsPhoto'),
    tool('product-avatar', 'product-avatar', 'productAvatar', 'needsPhotoAudio'),
    template('listing-set', 'listingSet'), template('packshot', 'packshot'), template('flat-lay', 'flatLay'),
    template('bundle', 'bundle'),
  ] },
  { id: 'specialist-social', slug: 'social', title: 'social', items: [
    tool('publish', 'publish', 'publish'), tool('cinema', 'cinema', 'cinema'),
    template('weekend', 'weekend'), template('festival', 'festival'), template('thumbnail', 'thumbnail'),
    template('lyric', 'lyric'),
  ] },
]);

/**
 * @param {Array<{items: Array<{key: string, href: string}>}>} sections  buildAllToolsSections output
 * @param {boolean} live  true once the model catalogue has loaded; tool entries need it, template drafts do not
 * @param {(key: string) => string} copy  localized specialist copy lookup
 * @returns {Array<{id: string, slug: string, title: string, items: Array<{id: string, href: string, label: string, needs: string}>}>}
 */
export function buildSpecialistGroups(sections, live, copy) {
  const toolsByKey = new Map(sections.flatMap(section => section.items).map(item => [item.key, item]));
  return SPECIALIST_GROUPS.map(group => ({
    id: group.id, slug: group.slug, title: copy(group.title),
    items: group.items.flatMap(item => {
      if (item.via === 'template') return [{ id: item.id, href: item.href, label: copy(item.label), needs: '' }];
      const found = live ? toolsByKey.get(item.key) : null;
      return found ? [{ id: item.id, href: found.href, label: copy(item.label), needs: item.needs ? copy(item.needs) : '' }] : [];
    }),
  }));
}
