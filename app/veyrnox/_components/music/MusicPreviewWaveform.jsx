'use client';
import { useI18n } from '../../../../components/I18nProvider.jsx';

/**
 * Track-list style waveform for a real preview clip: bars already played take the accent colour.
 * With `onSeek` it is a slider over the bars that works only while the clip plays; it stays in the page, so a clip
 * that ends does not drop keyboard focus.
 * @param {{ peaks: number[], progress: number, label: string, title?: string, seconds?: number, playing?: boolean, onSeek?: (fraction: number) => void }} props
 */
export function MusicPreviewWaveform({ peaks, progress, label, title, seconds, playing = false, onSeek }) {
  const { t } = useI18n();
  const at = Math.min(1, Math.max(0, progress));
  const played = Math.round(at * peaks.length);
  const bars = peaks.map((peak, index) => (
    <span
      key={index}
      aria-hidden="true"
      className={`w-full min-w-[2px] rounded-full transition-colors duration-[120ms] ease-out motion-reduce:transition-none ${index < played ? 'bg-vx-accent' : 'bg-vx-border-boost'}`}
      style={{ height: `${Math.max(8, Math.round(peak * 100))}%` }}
    />
  ));
  const row = 'flex h-12 items-center gap-[2px]';
  if (!onSeek) return <div role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(at * 100)} className={row}>{bars}</div>;
  const second = Math.round(at * seconds);
  return (
    <div className={`relative rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-vx-accent ${row}`}>
      {bars}
      <input type="range" min={0} max={seconds} step={1} value={second} aria-label={t('app.preview.seek', { title })} aria-valuetext={t('app.preview.time', { current: second, total: seconds })}
        aria-disabled={!playing || undefined} tabIndex={playing ? 0 : -1} onChange={event => { if (playing) onSeek(Number(event.target.value) / seconds); }}
        className={`absolute inset-0 m-0 h-full w-full opacity-0 ${playing ? 'cursor-pointer' : 'pointer-events-none'}`} />
    </div>
  );
}
