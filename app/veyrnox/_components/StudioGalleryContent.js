'use client';

import Image from 'next/image';
import { portraits, portraitOffer, trendingPortraits } from '../_lib/studioPortraits.mjs';
import { TrendDialog } from './TrendDialog';
import { matchesTrend, trendModel } from '../_lib/trends';
import { catalogue, homeRows, recommendations, seasonal, shelves, videoRows } from '../_lib/studioShelves.js';
import { StudioMedia } from './StudioMedia';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { galleryCopy } from '../../../lib/i18n/messages/motion/studioGallery.mjs';
import { goals } from '../_lib/motionDiscovery.mjs';
import { useCatalog } from '../_lib/useCatalog';
import { motionQuote } from '../_lib/motionDraft';
import { motionText } from '../_lib/motionText';
import { studioCards, studioProject } from '../_lib/studioCards.mjs';
import { motionTemplates, startMotion } from '../_lib/motionTemplates.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { motionLink } from '../_lib/motionReminder.mjs';
import { useNearViewport } from '../_lib/useNearViewport.js';
import { Icon } from './Icon';
import styles from './StudioGallery.module.css';

const filters = { viral: 'sparkle', marketing: 'send', presenter: 'user', shop: 'cube', design: 'palette' };
const topics = {
  launch: 'box-open', creator: 'first-look', fashion: 'runway', spaces: 'property',
  shop: 'gift-wrap', social: 'ornament', effects: 'petals', stories: 'pet-school',
  present: 'guest', beauty: 'scent', motion: 'train', design: 'album', rhythm: 'stage', remix: 'question',
};
function Poster({ card, say, prices, onTrend, draftLabel }) {
  const tile = useRef(null);
  const near = useNearViewport(tile, { margin: '600px', scrollMargin: '0px 600px' });
  const [playing, setPlaying] = useState(false);
  function preview() {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }
  const events = {
    onPointerEnter(event) { if (event.pointerType === 'mouse') preview(); },
    onPointerLeave() { setPlaying(false); },
    onFocus(event) { if (event.target.matches(':focus-visible')) preview(); },
    onBlur() { setPlaying(false); },
  };
  const media = near && (card.kind === 'image' ? <Image fill unoptimized src={card.poster} alt="" /> :
    <StudioMedia poster={card.poster} src={card.src} playing={playing} />);
  if (card.trend) return (
    <button ref={tile} type="button" className={styles.poster} aria-haspopup="dialog" {...events}
      onClick={() => { setPlaying(false); onTrend(card.trend); }}>
      {media}
      <span className={styles.caption}>{card.name}
        <span className={styles.remix}>
          <Icon name="play" size={14} />{card.trend.previewSeconds ?? card.trend.seconds}s
        </span>
        <small>{draftLabel}</small>
      </span>
    </button>
  );
  return (
    <Link ref={tile} className={styles.poster} href={card.href} prefetch={false} {...events}>
      {media}
      <span className={styles.caption}>{say('card.' + card.id, card.name)}
        {card.group === 'remix' && <span className={styles.remix}>
          <Icon name="shuffle" size={15} />{say('remix')}
        </span>}
        <small>{prices[card.id]}</small>
      </span>
    </Link>
  );
}

function Rail({ id, items, prices, say, grid = false, onTrend, available }) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const isTrends = !!onTrend;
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
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const visible = isTrends && expanded && words.length ? items.filter(({ trend }) => matchesTrend(trend, words)) : items;
  return (
    <section id={heading} className={styles.shelf} aria-labelledby={heading + '-title'}>
      <header>
        <div className={styles.titles}>
          <h2 id={heading + '-title'}>
            {isTrends ? <>{t('trends.title')} <em>{items.length}</em></> : id === 'season' ? <>{say('brand')} <em>{say('season')}</em></> :
              say(id === 'results' ? id : 'title.' + id)}
          </h2>
          {id === 'season' && <p>{say('seasonIntro')}</p>}
        </div>
        {id === 'season' && <Link className={styles.action} prefetch={false} href={motionLink('season')}>{say('seasonLink')}</Link>}
        {!grid && <button className={styles.action} type="button" aria-expanded={expanded}
          aria-controls={heading + '-cards'} onClick={() => setExpanded(!expanded)}>
          {isTrends && !expanded ? t('musicDiscover.home.seeAll') : say(expanded ? 'collapse' : 'expand')}
        </button>}
      </header>
      {isTrends && expanded && <label className={styles.search}>
        <input type="search" aria-label={t('trends.search')} placeholder={t('trends.search')} maxLength={80}
          value={search} onChange={event => setSearch(event.target.value)} />
        <Icon name="search" size={18} />
      </label>}
      {!visible.length && <p role="status">{t('presets.search.empty')}</p>}
      <div className={styles.viewport}>
        <div ref={track} id={heading + '-cards'} className={scrollable ? styles.track : styles.grid}>
          {visible.map(card => <Poster prices={prices} key={card.id} card={card} say={say} onTrend={onTrend}
            draftLabel={card.trend && t(trendModel(card.trend, available) ? 'trends.draft' : 'trends.preview')} />)}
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

export default function StudioGallery({ home = false, shelvesOnly = false, videoTrends = false }) {
  const { t } = useI18n();
  const say = (key, fallback = galleryCopy[key], vars) => tOr(t, 'app.studioGallery.' + key, fallback, vars);
  const { models, live, loading } = useCatalog();
  // Quote the default sequence, just as the editor does. No order is sent by a card.
  const prices = useMemo(() => {
    const label = motionText(t);
    const entries = [...portraits, ...motionTemplates, ...studioCards.filter(card => card.kind === 'video')];
    return Object.fromEntries(entries.map(item => {
      if (!live || loading) return [item.id, label(loading ? 'checking' : 'unpriced')];
      if (item.kind === 'image' && item.slots) {
        const offer = portraitOffer(item, models);
        return [item.id, offer ? label('projectGenerate', { total: offer.initial.price }) : label('unpriced')];
      }
      const draft = item.kind === 'video' ? studioProject(item, item.subject) : startMotion(item);
      const { total } = motionQuote(models, draft);
      return [item.id, total ? label('projectGenerate', { total }) : label('priceSettings')];
    }));
  }, [models, live, loading, t]);
  const [selectedTrend, setSelectedTrend] = useState(null);
  const available = live ? models : [];
  const rows = videoTrends ? (home ? homeRows : videoRows) : shelves.map(([id, items]) =>
    [id, id === 'trending' ? trendingPortraits(items) : items]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const term = query.trim().toLowerCase();
  const results = (filter || term) && (videoTrends ? catalogue : [...portraits, ...catalogue]).filter(card => {
    if (filter && filter !== 'type.' + card.group && !goals[filter]?.includes(card.group)
      && !(filter === 'viral' && card.group === 'remix')) return false;
    return !term || [say('card.' + card.id, card.name), card.collection, card.headline, say('type.' + card.group)]
      .join(' ').toLowerCase().includes(term);
  });
  return (
    <div className={styles.gallery} data-testid="studio-gallery">
      {home && !videoTrends && <Rail prices={prices} id="season" items={seasonal} say={say} grid />}
      {!home && !shelvesOnly && <Discovery {...{ query, setQuery, filter, setFilter, say }} />}
      {results ? <div>
        <div className={styles.summary}>
          <span role="status">{!results.length ? say('empty') : results.length === 1 ? say('single') :
            say('matches', galleryCopy.matches, { count: results.length })}</span>
          <button type="button" onClick={() => { setQuery(''); setFilter(''); }}>{say('clear')}</button>
        </div>
        {results.length ? <Rail prices={prices} id="results" items={results} say={say} grid /> :
          <Rail prices={prices} id="remix" items={recommendations} say={say} />}
      </div> : rows.map(([id, items]) => <Rail prices={prices} key={id} id={id} items={items} say={say}
        grid={id === 'season'} available={available} onTrend={videoTrends && id === 'trending' ? setSelectedTrend : undefined} />)}
      {videoTrends && selectedTrend && <TrendDialog item={selectedTrend} model={trendModel(selectedTrend, available)}
        t={t} returnPath="/app/trends" close={() => setSelectedTrend(null)} />}
    </div>
  );
}
