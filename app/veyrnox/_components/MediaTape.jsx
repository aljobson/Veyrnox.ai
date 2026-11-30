import { tapeLook } from '../_lib/tapeLook.mjs';

const CASE = '#2a2724';
const EDGE = '#0e0d0c';
const PAPER = '#f5f1e8';
const INK = '#1d1b17';
const SPOOL = '#6b4a2f';
const FOOT = '#3a3632';
const REELS = [52, 108];
const TEETH = [0, 60, 120, 180, 240, 300];

// The printed band on a label: three layouts, so a shelf of tapes does not repeat itself.
function Band({ look, x, y, width, height }) {
  if (look.pattern === 0) return [0, 1, 2].map((n) => <rect key={n} x={x} y={y + (n * height) / 3} width={width} height={height / 3} fill={n === 1 ? look.glow : look.fill} />);
  if (look.pattern === 1) return <><rect x={x} y={y} width={width} height={height} fill={look.fill} /><path d={`M${x + width * 0.55} ${y}h${width * 0.12}l${-height} ${height}h${-width * 0.12}zM${x + width * 0.75} ${y}h${width * 0.12}l${-height} ${height}h${-width * 0.12}z`} fill={look.glow} /></>;
  return <><rect x={x} y={y} width={width} height={height} fill={look.glow} /><rect x={x} y={y} width={width * 0.62} height={height} fill={look.fill} /></>;
}

const backdrop = (look) => ({ background: `radial-gradient(circle at 85% 10%, ${look.glow}, ${look.fill} 70%)` });

/** Decoration for one song: a cassette in the song's own colours. `playing` turns the reels. */
export function SongTape({ id, className = '', playing = false }) {
  const look = tapeLook(id);
  return (
    <div aria-hidden="true" data-testid="song-tape" data-playing={playing} className={`vx-cassette grid shrink-0 place-items-center overflow-hidden ${className}`} style={backdrop(look)}>
      <svg viewBox="0 0 160 100" className="h-auto max-h-[84%] w-[86%]">
        <rect x="2" y="2" width="156" height="96" rx="9" fill={CASE} stroke={EDGE} strokeWidth="2" />
        <rect x="14" y="10" width="132" height="54" rx="5" fill={PAPER} />
        <rect x="22" y="17" width="84" height="3" rx="1.5" fill={INK} opacity="0.4" />
        <Band look={look} x={14} y={28} width={132} height={30} />
        <rect x="32" y="33" width="96" height="22" rx="11" fill={INK} />
        <rect x="66" y="37" width="28" height="14" rx="2" fill={SPOOL} />
        {REELS.map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="44" r={cx === 52 ? 10 : 8} fill={SPOOL} />
            <g className="vx-reel">
              <circle cx={cx} cy="44" r="6" fill={PAPER} />
              {TEETH.map((deg) => <rect key={deg} x={cx - 0.9} y="38.5" width="1.8" height="3.4" fill={INK} transform={`rotate(${deg} ${cx} 44)`} />)}
            </g>
          </g>
        ))}
        <path d="M30 98 38 76H122L130 98Z" fill={FOOT} stroke={EDGE} strokeWidth="1.5" />
        <circle cx="62" cy="87" r="3" fill={EDGE} /><circle cx="98" cy="87" r="3" fill={EDGE} />
      </svg>
    </div>
  );
}

/** Decoration for a video with no picture yet: a video tape in the video's own colours. */
export function VideoTape({ id, className = '' }) {
  const look = tapeLook(id);
  return (
    <div aria-hidden="true" data-testid="video-tape" className={`grid shrink-0 place-items-center overflow-hidden ${className}`} style={backdrop(look)}>
      <svg viewBox="0 0 160 100" className="h-auto max-h-[84%] w-[86%]">
        <rect x="2" y="8" width="156" height="84" rx="4" fill={CASE} stroke={EDGE} strokeWidth="2" />
        <rect x="2" y="78" width="156" height="14" fill={FOOT} />
        <rect x="12" y="22" width="36" height="42" rx="3" fill={INK} /><rect x="112" y="22" width="36" height="42" rx="3" fill={INK} />
        {[30, 130].map((cx) => <g key={cx}><circle cx={cx} cy="43" r="15" fill={SPOOL} /><circle cx={cx} cy="43" r="8" fill={PAPER} />{TEETH.map((deg) => <rect key={deg} x={cx - 1} y="36" width="2" height="4" fill={INK} transform={`rotate(${deg} ${cx} 43)`} />)}</g>)}
        <rect x="53" y="18" width="54" height="50" rx="3" fill={PAPER} />
        <Band look={look} x={53} y={44} width={54} height={18} />
        <rect x="59" y="25" width="36" height="3" rx="1.5" fill={INK} opacity="0.4" /><rect x="59" y="33" width="24" height="3" rx="1.5" fill={INK} opacity="0.4" />
      </svg>
    </div>
  );
}

/** The printed spine of a video's box, beside its picture and never over it. */
export function VideoSpine({ id, className = '' }) {
  const look = tapeLook(id);
  return (
    <svg aria-hidden="true" data-testid="video-spine" viewBox="0 0 16 100" preserveAspectRatio="none" className={className}>
      <rect width="16" height="100" fill={CASE} /><Band look={look} x={0} y={12} width={16} height={34} />
      <rect y="62" width="16" height="22" fill={PAPER} /><rect x="15" width="1" height="100" fill={EDGE} />
    </svg>
  );
}
