'use client';

import dynamic from 'next/dynamic';

// The price list, projects and playback controls need the live browser catalogue.
// Keep their data out of the server bundle and reserve the initial viewport.
export default dynamic(() => import('./StudioGalleryContent'), {
  ssr: false,
  loading: () => <div aria-busy="true" className="min-h-screen rounded-2xl bg-vx-panel/30" />,
});
