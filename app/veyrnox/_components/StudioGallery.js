'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { galleryCopy } from '../../../lib/i18n/messages/motion/studioGallery.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { editorLink } from '../_lib/motionEvents.mjs';
import { Icon } from './Icon';
import { StudioMedia } from './StudioMedia';
import styles from './StudioMedia.module.css';

const samples = ['winter', 'guest', 'gift-wrap', 'night', 'frost', 'quest'];

// This row is usable even before the full interactive catalogue has arrived.
export function StudioLoading({ editor = false }) {
  const { t } = useI18n();
  const say = key => tOr(t, 'app.studioGallery.' + key, galleryCopy[key]);
  return <div id={editor ? 'motion-templates' : undefined} className={styles.loading}>
    <p role="status"><Icon name="filmSlate" size={20} />{say(editor ? 'opening' : 'loading')}</p>
    <div>{samples.map(id => (
      <Link key={id} href={editorLink(id)} prefetch={false}>
        <StudioMedia eager poster={motionMedia(id) + '.jpg'} src={motionMedia(id) + '.mp4'} />
        <strong>{say('card.' + id)}</strong>
      </Link>
    ))}</div>
  </div>;
}

const StudioGallery = dynamic(() => import('./StudioGalleryContent'), {
  ssr: false,
  loading: () => <StudioLoading />,
});
export default StudioGallery;
