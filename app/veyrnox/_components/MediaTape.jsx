// The waveform mark: five bars, one line weight, in muted text. The only drawing a song without cover art gets.
const BARS = [[4, 10, 14], [8, 6, 18], [12, 3, 21], [16, 7, 17], [20, 10, 14]];

/** A song's picture: its cover art, or a flat neutral tile with one waveform mark. Nothing moves and no song gets its own colour. */
export function SongCover({ src, alt = '', className = '' }) {
  if (src) return <img src={src} alt={alt} loading="lazy" decoding="async" data-testid="song-cover" className={`shrink-0 object-cover ${className}`} />;
  return (
    <div aria-hidden="true" data-testid="song-cover" className={`grid shrink-0 place-items-center bg-vx-panel-raised text-vx-fg-muted ${className}`}>
      <svg viewBox="0 0 24 24" className="h-[38%] max-h-10 w-[38%] max-w-10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        {BARS.map(([x, y1, y2]) => <line key={x} x1={x} y1={y1} x2={x} y2={y2} />)}
      </svg>
    </div>
  );
}

/** Decoration for a video with no picture yet: a clapperboard, so audio and video differ at a glance. */
export function VideoCover({ className = '' }) {
  return (
    <div aria-hidden="true" data-testid="video-cover" className={`grid shrink-0 place-items-center bg-vx-panel-raised text-vx-fg-muted ${className}`}>
      <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M3 10h18v10H3zM3 10 2 6l17-4 1 4zM7 5l3 3.5M12 4l3 3.5M10 13l5 2.5-5 2.5z" /></svg>
    </div>
  );
}
