'use client';

import { StudioMedia } from './StudioMedia';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { galleryCopy } from '../../../lib/i18n/messages/motion/studioGallery.mjs';
import { homeCollectionsCopy } from '../../../lib/i18n/messages/motion/homeLinks.mjs';
import { goals } from '../_lib/motionDiscovery.mjs';
import { useCatalog } from '../_lib/useCatalog';
import { motionQuote } from '../_lib/motionDraft';
import { motionText } from '../_lib/motionText';
import { studioCards, studioProject } from '../_lib/studioCards.mjs';
import { motionTemplates, startMotion } from '../_lib/motionTemplates.mjs';
import { editorLink } from '../_lib/motionEvents.mjs';
import { motionMedia, remixMedia } from '../_lib/motionMedia.mjs';
import { motionLink } from '../_lib/motionReminder.mjs';
import { Icon } from './Icon';
import styles from './StudioGallery.module.css';

const filters = { viral: 'sparkle', marketing: 'send', presenter: 'user', shop: 'cube', design: 'palette' };
const topics = {
  launch: 'box-open', creator: 'first-look', fashion: 'runway', spaces: 'property',
  shop: 'gift-wrap', social: 'ornament', effects: 'petals', stories: 'pet-school',
  present: 'guest', beauty: 'scent', motion: 'train', design: 'album', rhythm: 'stage', remix: 'question',
};
const cards = motionTemplates.filter(({ id }) => motionMedia(id)).map(({ id, name, group, headline, collection }) => ({
  id, name, group, headline, collection, href: editorLink(id),
  poster: motionMedia(id) + '.jpg', src: motionMedia(id) + '.mp4',
}));
const remixes = homeCollectionsCopy.groups.find(({ id }) => id === 'remixes').clips.map(([, name, id]) => ({
  id, name, group: 'remix', href: '/app/templates?studioCard=' + id + '#motion-templates', ...remixMedia(id),
}));
const catalogue = [...remixes, ...cards];
const selected = (...ids) => ids.map(id => catalogue.find(card => card.id === id)).filter(Boolean);
const seasonal = selected('winter', 'ornament', 'frost', 'gift-wrap', 'midnight', 'autumn',
  'birthday', 'invite', 'wedding', 'festival', 'halloween', 'graduation');
const recommendations = [...remixes, ...selected('pet-dance', 'wildlife', 'duet', 'petals', 'dance')];
const shelves = [
  ['remix', selected('paper-city', 'pet-dance', 'field', 'splash', 'wildlife', 'winter', 'duet', 'petals', 'dance')],
  ['trending', selected(
    'cloudfall', 'paper-city', 'in-hand', 'light-trail', 'eyewear', 'zoom',
    'backyard-orbit', 'pet-school', 'drive', 'petal-rain', 'giant', 'river',
    'profile', 'orbit', 'echo', 'wipe', 'miniature', 'pocket-size',
    'crane', 'levitate', 'freeze', 'billboard', 'trailer', 'floating',
  )],
  ...['social', 'effects', 'fashion', 'launch', 'shop', 'present', 'creator', 'motion', 'stories',
    'spaces', 'beauty', 'design', 'rhythm'].map(id => [id, cards.filter(card => card.group === id)]),
];

function Poster({ card, say, prices }) {
  const [playing, setPlaying] = useState(false);
  function preview() {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }
  return (
    <Link className={styles.poster} href={card.href} prefetch={false}
      onPointerEnter={event => { if (event.pointerType === 'mouse') preview(); }}
      onPointerLeave={() => setPlaying(false)}
      onFocus={event => { if (event.target.matches(':focus-visible')) preview(); }}
      onBlur={() => setPlaying(false)}>
      <StudioMedia poster={card.poster} src={card.src} playing={playing} />
      <span className={styles.caption}>{say('card.' + card.id, card.name)}
        {card.group === 'remix' && <span className={styles.remix}>
          <Icon name="shuffle" size={15} />{say('remix')}
        </span>}
        <small>{prices[card.id]}</small>
      </span>
    </Link>
  );
}

function Rail({ id, items, prices, say, grid = false }) {
  const track = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: false });
  const scrollable = !grid && !expanded;
  useEffect(() => {
    if (!scrollable) return;
    const element = track.current;
    function measure() {
      const offset = Math.abs(element.scrollLeft);
      const start = offset < 2;
      const end = offset + element.clientWidth >= element.scrollWidth - 2;
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, [scrollable]);

  function page(direction) {
    const element = track.current;
    const sign = getComputedStyle(element).direction === 'rtl' ? -1 : 1;
    element.scrollBy({ left: sign * direction * element.clientWidth });
  }
  if (!items.length) return null;
  const heading = 'gallery-' + id;
  return (
    <section id={heading} className={styles.shelf} aria-labelledby={heading + '-title'}>
      <header>
        <div className={styles.titles}>
          <h2 id={heading + '-title'}>
            {id === 'season' ? <>{say('brand')} <em>{say('season')}</em></> :
              say(id === 'results' ? id : 'title.' + id)}
          </h2>
          {id === 'season' && <p>{say('seasonIntro')}</p>}
        </div>
        {id === 'season' && <Link className={styles.action} prefetch={false} href={motionLink('season')}>{say('seasonLink')}</Link>}
        {!grid && <button className={styles.action} type="button" aria-expanded={expanded}
          aria-controls={heading + '-cards'} onClick={() => setExpanded(!expanded)}>
          {say(expanded ? 'collapse' : 'expand')}
        </button>}
      </header>
      <div className={styles.viewport}>
        <div ref={track} id={heading + '-cards'} className={scrollable ? styles.track : styles.grid}>
          {items.map(card => <Poster prices={prices} key={card.id} card={card} say={say} />)}
        </div>
        {scrollable && <>
          <button type="button" className={styles.back} aria-label={say('previous')} disabled={edges.start}
            onClick={() => page(-1)}><Icon name="chevronLeft" /></button>
          <button type="button" className={styles.forward} aria-label={say('next')} disabled={edges.end}
            onClick={() => page(1)}><Icon name="chevronRight" /></button>
        </>}
      </div>
    </section>
  );
}

function Discovery({ query, setQuery, filter, setFilter, say }) {
  const [all, setAll] = useState(false);
  const select = id => setFilter(filter === id ? '' : id);
  return (
    <div className={styles.discovery}>
      <label className={styles.search}>
        <input type="search" aria-label={say('search')} placeholder={say('search')} maxLength={120}
          value={query} onChange={event => setQuery(event.target.value)} />
        <Icon name="search" size={18} />
      </label>
      <div className={styles.filters}>
        {Object.entries(filters).map(([id, icon]) =>
          <button type="button" key={id} aria-pressed={filter === id} onClick={() => select(id)}>
            <Icon name={icon} size={15} />{say(id)}
          </button>)}
      </div>
      <h2>{say('explore')}</h2>
      <div className={styles.explore}>
        <div className={all ? styles.allTypes : styles.types} id="gallery-types">
          {Object.entries(topics).map(([group, id]) =>
            <button type="button" key={group} aria-pressed={filter === 'type.' + group}
              onClick={() => select('type.' + group)}>
              {say('type.' + group)}
              <span className={styles.topicArt}><StudioMedia poster={motionMedia(id) + '.jpg'} src={motionMedia(id) + '.mp4'} /></span>
            </button>)}
        </div>
        <button type="button" className={styles.more} aria-expanded={all} aria-controls="gallery-types"
          onClick={() => setAll(!all)}>
          <Icon name="gridFour" />{say(all ? 'less' : 'more')}<Icon name={all ? 'chevronUp' : 'chevronRight'} />
        </button>
      </div>
    </div>
  );
}

export default function StudioGallery({ home = false, shelvesOnly = false }) {
  const { t } = useI18n();
  const say = (key, fallback = galleryCopy[key], vars) => tOr(t, 'app.studioGallery.' + key, fallback, vars);
  const { models, live, loading } = useCatalog();
  // Quote the default sequence, just as the editor does. No order is sent by a card.
  const prices = useMemo(() => {
    const label = motionText(t);
    const entries = [...motionTemplates, ...studioCards.filter(card => card.kind === 'video')];
    return Object.fromEntries(entries.map(item => {
      if (!live || loading) return [item.id, label(loading ? 'checking' : 'unpriced')];
      const draft = item.kind === 'video' ? studioProject(item, item.subject) : startMotion(item);
      const { total } = motionQuote(models, draft);
      return [item.id, total ? label('projectGenerate', { total }) : label('priceSettings')];
    }));
  }, [models, live, loading, t]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const term = query.trim().toLowerCase();
  const results = (filter || term) && catalogue.filter(card => {
    if (filter && filter !== 'type.' + card.group && !goals[filter]?.includes(card.group)
      && !(filter === 'viral' && card.group === 'remix')) return false;
    return !term || [say('card.' + card.id, card.name), card.collection, card.headline, say('type.' + card.group)]
      .join(' ').toLowerCase().includes(term);
  });
  return (
    <div className={styles.gallery} data-testid="studio-gallery">
      {home ? <Rail prices={prices} id="season" items={seasonal} say={say} grid /> :
        !shelvesOnly && <Discovery {...{ query, setQuery, filter, setFilter, say }} />}
      {results ? <div>
        <div className={styles.summary}>
          <span role="status">{!results.length ? say('empty') : results.length === 1 ? say('single') :
            say('matches', galleryCopy.matches, { count: results.length })}</span>
          <button type="button" onClick={() => { setQuery(''); setFilter(''); }}>{say('clear')}</button>
        </div>
        {results.length ? <Rail prices={prices} id="results" items={results} say={say} grid /> :
          <Rail prices={prices} id="remix" items={recommendations} say={say} />}
      </div> : shelves.map(([id, items]) => <Rail prices={prices} key={id} id={id} items={items} say={say} />)}
    </div>
  );
}
