'use client';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { CLIPS } from '../_lib/leavingHiggsfield';

/** Our own clips, one at a time. Nothing plays, or downloads, until it is asked for. */
export function ClipPicker({ children }) {
  const [clip, setClip] = useState(CLIPS[0]);
  const video = useRef(null);
  const picked = useRef(false);

  useEffect(() => {
    // A browser may refuse to start with sound; the player's own button still works.
    if (picked.current) video.current?.play().catch(() => {});
  }, [clip]);

  function pick(next) {
    picked.current = true;
    if (next === clip) video.current?.play().catch(() => {});
    else setClip(next);
  }

  return (
    <figure>
      <video
        key={clip.id}
        ref={video}
        src={`/examples/${clip.id}.mp4`}
        poster={`/examples/${clip.id}.jpg`}
        aria-label={clip.name}
        width={1280}
        height={720}
        controls
        playsInline
        preload="none"
        className="block aspect-video w-full rounded-2xl border border-vx-border bg-black"
      >
        {clip.captions && <track kind="captions" src={`/examples/${clip.id}.vtt`} srcLang="en" label="English" default />}
      </video>
      <div role="group" aria-label="Choose a clip" className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {CLIPS.map((item) => (
          <button key={item.id} type="button" aria-pressed={item === clip} onClick={() => pick(item)} className="group vx-press rounded-xl text-start text-sm text-vx-fg-body aria-pressed:font-bold aria-pressed:text-vx-fg">
            <Image src={`/examples/${item.id}.jpg`} alt="" width={1280} height={720} sizes="(max-width: 639px) 33vw, 110px" className="aspect-video w-full rounded-xl border-2 border-transparent object-cover group-aria-pressed:border-vx-accent" />
            <span className="mt-1 block">{item.name}</span>
          </button>
        ))}
      </div>
      <figcaption className="mt-4 text-sm text-vx-fg-muted">{children}</figcaption>
    </figure>
  );
}
