'use client';

/**
 * Track-list style waveform for a real preview clip: bars already played take the accent colour.
 * @param {{ peaks: number[], progress: number, label: string }} props
 */
export function MusicPreviewWaveform({ peaks, progress, label }) {
  const played = Math.round(Math.min(1, Math.max(0, progress)) * peaks.length);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={Math.round(progress * 100)}
      className="flex h-12 items-center gap-[2px]"
    >
      {peaks.map((peak, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={`w-full min-w-[2px] rounded-full transition-colors duration-150 ${index < played ? 'bg-vx-accent' : 'bg-vx-border-boost'}`}
          style={{ height: `${Math.max(8, Math.round(peak * 100))}%` }}
        />
      ))}
    </div>
  );
}
