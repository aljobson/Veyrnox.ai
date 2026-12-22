/**
 * A Library image a tool cannot take because a side is over its limit (UAT 22 Dec L-2 / N-1):
 * Upscale 2x Clean takes up to 1024 px a side (CRUN_UPSCALE_MAX_EDGE, lib/crunImageTools.js).
 * Unknown sizes (not loaded yet) pass; the server still checks the file.
 */
export function overMaxSide(width, height, maxSide) {
  if (!Number.isFinite(maxSide) || maxSide <= 0) return false;
  if (!Number.isFinite(width) || !Number.isFinite(height) || !width || !height) return false;
  return Math.max(width, height) > maxSide;
}
