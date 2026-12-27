import { homeCollectionsCopy } from '../../../lib/i18n/messages/motion/homeLinks.mjs';
import { motionTemplates } from './motionTemplates.mjs';
import { editorLink } from './motionEvents.mjs';
import { motionMedia, remixMedia } from './motionMedia.mjs';
import { browseTrends } from './trends.js';
import previews from './trendPreviews.json' with { type: 'json' };

// Tested videos already appear in HomeTemplateCatalog. Only the playable
// draft previews belong here, with the same assets and IDs as /trends.
const trends = browseTrends({
  cards: [], previews: previews.filter(item => item.playable), popularIds: [],
  category: 'all', kind: 'video', sort: 'featured', query: '',
}).map(trend => ({
  id: trend.id, name: trend.name, trend,
  poster: '/trends/' + trend.id + '.webp', src: '/trends/' + trend.id + '.mp4',
}));

function appVideoShelves(rows) {
  const ids = new Set();
  const sources = new Set();
  return [['trending', trends], ...rows].map(([id, items]) => [id, items.filter(card => {
    if (ids.has(card.id) || sources.has(card.src)) return false;
    ids.add(card.id);
    sources.add(card.src);
    return true;
  })]).filter(([, items]) => items.length);
}

const cards = motionTemplates.filter(({ id }) => motionMedia(id)).map(({ id, name, group, headline, collection }) => ({
  id, name, group, headline, collection, href: editorLink(id),
  poster: motionMedia(id) + '.jpg', src: motionMedia(id) + '.mp4',
}));
const remixes = homeCollectionsCopy.groups.find(({ id }) => id === 'remixes').clips.map(([, name, id]) => ({
  id, name, group: 'remix', href: '/app/templates?studioCard=' + id + '#motion-templates', ...remixMedia(id),
}));
export const catalogue = [...remixes, ...cards];
const selected = (...ids) => ids.map(id => catalogue.find(card => card.id === id)).filter(Boolean);
export const seasonal = selected('winter', 'ornament', 'frost', 'gift-wrap', 'midnight', 'autumn',
  'birthday', 'invite', 'wedding', 'festival', 'halloween', 'graduation');
export const recommendations = [...remixes, ...selected('pet-dance', 'wildlife', 'duet', 'petals', 'dance')];
const byGroup = ['social', 'effects', 'fashion', 'launch', 'shop', 'present', 'creator', 'motion', 'stories',
  'spaces', 'beauty', 'design', 'rhythm'].map(id => [id, cards.filter(card => card.group === id)]);
const remixPicks = selected('pet-dance', 'field', 'splash', 'wildlife', 'winter', 'duet', 'petals', 'dance');
export const shelves = [
  ['remix', [...selected('paper-city'), ...remixPicks]],
  ['trending', selected(
    'cloudfall', 'paper-city', 'in-hand', 'light-trail', 'eyewear', 'zoom',
    'backyard-orbit', 'pet-school', 'drive', 'petal-rain', 'giant', 'river',
    'profile', 'orbit', 'echo', 'wipe', 'miniature', 'pocket-size',
    'crane', 'levitate', 'freeze', 'billboard', 'trailer', 'floating',
  )],
  ...byGroup,
];

// On the app home each motion edit has one shelf. The themed rows already
// include the motion picks from Templates' Trending row.
const appRemixes = [...remixes, ...remixPicks];
export const homeRows = appVideoShelves([['season', seasonal], ['remix', appRemixes], ...byGroup]);
export const videoRows = appVideoShelves([['remix', appRemixes], ...byGroup]);
