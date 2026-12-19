'use client';
import { useEffect, useState } from 'react';
import { VxAudio } from './AudioBar';

// Only a picked file, a secure address or our own path is shown; any other address is dropped.
function shownAddress(address) {
  if (typeof address !== 'string') return '';
  if (address.startsWith('blob:')) return address;
  if (address.startsWith('https://')) return address;
  if (address.startsWith('//')) return '';
  if (address.startsWith('/')) return address;
  return '';
}

/** The attached file itself: the picture, or a player for a video or a sound. `label` is what a screen reader calls it. */
export function SourcePreview({ kind, url: address, label, className }) {
  const url = shownAddress(address);
  if (!url) return null;
  // The fragment makes iOS paint the first frame instead of a black box.
  if (kind === 'video') return <video src={url.includes('#') ? url : `${url}#t=0.001`} controls playsInline preload="metadata" aria-label={label} className="max-h-48 w-full rounded-sm bg-black object-contain" />;
  if (kind === 'audio') return <CardPlayer url={url} label={label} />;
  return <img src={url} alt={label} className={`shrink-0 bg-black ${className || 'h-16 w-16 rounded-sm object-cover'}`} />;
}

// The shared player inside a small card: full-size targets, a visible progress line with no time left beside it, and with
// very large text the line takes a row of its own.
function CardPlayer({ url, label }) {
  return <div role="group" aria-label={label} className="@container w-full min-w-0">
    <VxAudio src={url} preload="metadata" aria-label={label} className="[&_button]:h-12 [&_button]:w-12 [&_input]:h-12 [&_input+span]:hidden [&_input::-webkit-slider-runnable-track]:bg-[image:var(--seek)] [&_input::-moz-range-track]:bg-[image:var(--seek)] @max-[12rem]:[&>div]:flex-wrap @max-[12rem]:[&>div]:rounded-2xl @max-[12rem]:[&>div>div]:order-last @max-[12rem]:[&>div>div]:basis-full" />
  </div>;
}

/** A picked picture that has no address of its own yet; the address lives only as long as the picture is on screen. */
export function FilePicture({ file, label, className }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <SourcePreview kind="image" url={url} label={label} className={className} />;
}
