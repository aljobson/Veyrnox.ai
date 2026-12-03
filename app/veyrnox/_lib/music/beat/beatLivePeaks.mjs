// Rolling peak history for the live input waveform. Pure so it can be tested without audio.
export function createLivePeaks({ sampleRate, seconds = 8, columns = 240 } = {}) {
  const perColumn = Math.max(1, Math.floor((sampleRate * seconds) / columns));
  const peaks = new Float32Array(columns);
  let head = 0, filled = 0, inColumn = 0, current = 0;
  return {
    columns,
    push(samples) {
      for (let i = 0; i < samples.length; i++) {
        const v = Math.abs(samples[i]); if (v > current) current = v;
        if (++inColumn >= perColumn) { peaks[head] = Math.min(1, current); head = (head + 1) % columns; filled = Math.min(columns, filled + 1); inColumn = 0; current = 0; }
      }
    },
    // Oldest first; the column still filling is appended so the trace moves smoothly.
    snapshot() {
      const out = new Float32Array(columns); const start = (head - filled + columns) % columns;
      out.fill(0);
      const shift = inColumn ? 1 : 0, kept = Math.min(filled, columns - shift);
      for (let i = 0; i < kept; i++) out[columns - shift - kept + i] = peaks[(start + filled - kept + i) % columns];
      if (shift) out[columns - 1] = Math.min(1, current);
      return out;
    },
    reset() { peaks.fill(0); head = 0; filled = 0; inColumn = 0; current = 0; },
  };
}
