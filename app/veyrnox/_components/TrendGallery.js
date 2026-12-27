'use client';

import { useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { useCatalog } from '../_lib/useCatalog';
import { useTemplateSearch } from '../_lib/useTemplates';
import { usePopularTemplates } from '../_lib/usePopularTemplates';
import { useClipPlayback } from '../_lib/useClipPlayback';
import { browseTrends, trendModel, trendTags } from '../_lib/trends';
import { Icon } from './Icon';
import { TrendDialog } from './TrendDialog';
import { PresetCard } from './PresetCard';
import styles from './TrendGallery.module.css';

const categories = ['all', 'new', 'featuring-you', 'popular', 'christmas', 'celebrations', 'movies', 'cartoons', 'products', 'realistic', 'fashion', 'dance', 'cars', 'animals', 'action', 'comedy', 'magic', 'horror', 'vfx'];
const kinds = ['all', 'image', 'video'];
const batch = 24;
const defaults = { category: 'all', kind: 'all', ready: false, sort: 'featured', query: '' };
const poster = item => '/trends/' + item.id + '.webp';
const video = item => '/trends/' + item.id + '.mp4';

function PreviewCard({ item, onOpen, draft, t }) {
  const root = useRef(null);
  const player = useRef(null);
  const seconds = item.previewSeconds ?? item.seconds;
  useClipPlayback(root, player, item.playable);
  return (
    <button ref={root} type="button" className={styles.tile} onClick={onOpen} aria-haspopup="dialog">
      {item.playable
        ? <video ref={player} preload="none" muted loop playsInline poster={poster(item)} src={video(item)} />
        : <img loading="lazy" src={poster(item)} alt="" />}
      <span className={styles.badge}>{draft ? t('trends.draft') : t('trends.preview')}</span>
      <span className={styles.caption}>
        <strong>{item.name}</strong>
        {item.playable && <span><Icon name="play" />{seconds ? seconds + 's' : ''}</span>}
      </span>
    </button>
  );
}

export function TrendGallery({ cards, previews, initialTrend }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  const popularIds = usePopularTemplates();
  const [filters, setFilters] = useState(defaults);
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(batch);
  const [selected, setSelected] = useState(() => previews.find(item => item.id === initialTrend) ?? null);
  function closePreview() {
    setSelected(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('trend')) {
      url.searchParams.delete('trend');
      window.history.replaceState(null, '', url);
    }
  }
  const searched = useTemplateSearch(cards, filters.query);
  const available = live ? models : [];
  const results = browseTrends({ cards: searched, previews, popularIds, ...filters, models: available });
  const tags = new Set([...cards, ...previews].flatMap(trendTags));
  function change(values) {
    setLimit(batch);
    setFilters(current => ({ ...current, ...values }));
  }
  function label(id) {
    return ['featuring-you', 'celebrations', 'products'].includes(id)
      ? t('trends.' + id) : t('presets.cat.' + id.toUpperCase());
  }
  return (
    <section className={styles.gallery} aria-labelledby="trend-heading">
      <header><h1 id="trend-heading">{t('trends.title')}</h1><p>{t('trends.lead')}</p></header>
      <div className={styles.toolbar}>
        <div className={styles.categories} role="group" aria-label={t('presets.categories.title')}>
          {categories.filter(id => id === 'all' || tags.has(id)).map(id => (
            <button key={id} type="button" aria-pressed={filters.category === id}
              onClick={() => change({ category: id })}>{label(id)}</button>
          ))}
        </div>
        <div className={styles.tools}>
          <label><Icon name="search" size={18} /><input type="search" maxLength={80}
            aria-label={t('trends.search')} placeholder={t('trends.search')} value={filters.query}
            onChange={event => change({ query: event.target.value })} /></label>
          <select value={filters.sort} aria-label={t('trends.sort')} onChange={event => change({ sort: event.target.value })}>
            <option value="featured">{t('trends.featured')}</option>
            <option value="popular">{t('presets.cat.POPULAR')}</option>
            <option value="new">{t('trends.latest')}</option>
          </select>
          <button type="button" aria-label={t('presets.filter')} aria-expanded={expanded}
            aria-controls="trend-filters" aria-pressed={filters.kind !== 'all' || filters.ready}
            onClick={() => setExpanded(!expanded)}><Icon name="sliders" size={19} />{t('trends.filters')}</button>
        </div>
      </div>
      <div id="trend-filters" hidden={!expanded} className={styles.filters}>
        <div role="group" aria-label={t('templates.kind.label')}>
          {kinds.map(id => <button key={id} type="button" aria-pressed={filters.kind === id}
            onClick={() => change({ kind: id })}>{t(id === 'all' ? 'presets.cat.ALL' : 'templates.kind.' + id)}</button>)}
        </div>
        <label><input type="checkbox" checked={filters.ready} onChange={event => change({ ready: event.target.checked })} />{t('trends.usable')}</label>
        <button type="button" onClick={() => change(defaults)}>{t('musicDiscover.home.clearFilters')}</button>
      </div>
      <div className={styles.grid}>
        {results.slice(0, limit).map(item => item.tags
          ? <PreviewCard key={'preview-' + item.id} item={item} t={t} draft={trendModel(item, available)} onOpen={() => setSelected(item)} />
          : <PresetCard key={item.id} preset={item} catalog={models} variant="trend" />)}
      </div>
      {!results.length && <div className={styles.empty} role="status"><p>{t('presets.search.empty')}</p>
        <button type="button" onClick={() => change(defaults)}>{t('musicDiscover.home.clearFilters')}</button></div>}
      {results.length > limit && <button className={styles.more} type="button" onClick={() => setLimit(limit + batch)}>{t('presets.more')}</button>}
      {selected && <TrendDialog item={selected} model={trendModel(selected, available)} t={t} close={closePreview} />}
    </section>
  );
}
