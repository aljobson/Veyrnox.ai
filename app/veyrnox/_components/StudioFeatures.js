'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { studioFeaturesCopy } from '../../../lib/i18n/messages/motion/studioFeatures.mjs';
import { editorLink } from '../_lib/motionEvents.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { BrandName } from './BrandName';
import { Icon } from './Icon';
import { Logo } from './Logo';
import styles from './StudioFeatures.module.css';

const features = [
  { id: 'winter', base: motionMedia('ornament'), href: editorLink('ornament') },
  { id: 'avatar', base: '/examples/talking-avatar', href: '/app/features/talking-avatar' },
  { id: 'animal', base: '/examples/talking-animals', href: '/app/features/talking-animals' },
];
const filmFrames = ['guest', 'journey', 'documentary', 'science'];
const picks = ['guest', 'night', 'stop-motion', 'gift-wrap', 'pet-school', 'documentary', 'journey', 'science', 'quest'];

// Only the poster is requested until someone hovers or navigates with the keyboard.
function PreviewLink({ href, base, children, caption, className }) {
  const [playing, setPlaying] = useState(false);
  function play() {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }
  return (
    <Link href={href} prefetch={false} className={className}
      onPointerEnter={event => { if (event.pointerType !== 'touch') play(); }}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) play(); }}
      onPointerLeave={() => setPlaying(false)} onBlur={() => setPlaying(false)}>
      <span className={styles.scene} aria-hidden="true">
        <Image fill alt="" loading={children ? 'eager' : 'lazy'} src={base + '.jpg'} />
        {playing && <video muted autoPlay playsInline loop src={base + '.mp4'} poster={base + '.jpg'}
          onError={() => setPlaying(false)} />}
        {children}
      </span>
      {caption}
    </Link>
  );
}

function Artwork({ id, say }) {
  if (id === 'winter') {
    return (
      <span className={styles.winter}>
        <strong>{say('winter')}</strong>
        <em>{say('edition')}</em>
      </span>
    );
  }
  return (
    <>
      {id === 'avatar' && (
        <span className={styles.frames}>
          {filmFrames.map(key => (
            <Image key={key} src={motionMedia(key) + '.jpg'} width={200} height={112} loading="eager" alt="" />
          ))}
        </span>
      )}
      <span className={styles.lockup}>
        <Logo size="1.12em" /><BrandName />
        <em>{say(id)}</em>
      </span>
    </>
  );
}

function TemplateStrip({ say }) {
  const track = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  useEffect(() => {
    const row = track.current;
    function check() {
      const x = Math.abs(row.scrollLeft);
      const start = x < 2;
      const end = x + row.clientWidth >= row.scrollWidth - 2;
      setEdges(old => old.start === start && old.end === end ? old : { start, end });
    }
    const resize = new ResizeObserver(check);
    resize.observe(row);
    row.addEventListener('scroll', check);
    return () => {
      resize.disconnect();
      row.removeEventListener('scroll', check);
    };
  }, []);
  function move(direction) {
    const row = track.current;
    const step = Math.abs(row.children[1].offsetLeft - row.children[0].offsetLeft);
    const sign = getComputedStyle(row).direction === 'rtl' ? -1 : 1;
    row.scrollBy({ left: sign * direction * step });
  }
  return (
    <div className={styles.promo}>
      <Link href="#gallery-remix" prefetch={false} className={styles.invite}>
        <strong>{say('intro')} <em>{say('highlight')}</em> {say('subject')}</strong>
        <span>{say('browse')}</span>
      </Link>
      <div className={styles.slider}>
        <div ref={track} className={styles.track} role="group" aria-label={say('trending')}>
          {picks.map(key => (
            <PreviewLink key={key} base={motionMedia(key)} href={editorLink(key)}
              className={styles.clip} caption={<span className={styles.title}>{say(key)}</span>} />
          ))}
        </div>
        <button type="button" className={styles.previous} aria-label={say('previous')}
          disabled={edges.start} onClick={() => move(-1)}>
          <Icon name="chevronLeft" />
        </button>
        <button type="button" className={styles.next} aria-label={say('next')}
          disabled={edges.end} onClick={() => move(1)}>
          <Icon name="chevronRight" />
        </button>
      </div>
    </div>
  );
}

export default function StudioFeatures({ promoOnly = false }) {
  const { t } = useI18n();
  const say = key => tOr(t, 'app.explore.features.' + key, studioFeaturesCopy[key]);
  return (
    <section aria-label={say('features')} className={styles.features} data-testid="studio-features">
      {!promoOnly && (
        <div className={styles.posters}>
          {features.map(({ id, href, base }) => (
            <PreviewLink key={id} href={href} base={base} className={styles.poster}
              caption={<span className={styles.caption}>
                <strong>{say(id + 'Title')}</strong>
                <span>{say(id + 'Detail')}</span>
              </span>}>
              <Artwork id={id} say={say} />
            </PreviewLink>
          ))}
        </div>
      )}
      <TemplateStrip say={say} />
    </section>
  );
}
