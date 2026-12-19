// Pure rules behind LiveSlider, so the keyboard steps and the thumb position are unit-tested.
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const decimals = (step) => (String(step).split('.')[1] || '').length;

/** How far along the track a value sits, 0 to 1. A range with no room sits at the start. */
export function sliderFraction({ value, min, max }) {
  const room = Number(max) - Number(min);
  const at = (Number(value) - Number(min)) / room;
  return room > 0 && Number.isFinite(at) ? clamp(at, 0, 1) : 0;
}

/** `steps` steps from `value`, on the same grid the browser uses, inside the range. */
export function stepSlider({ value, min, max, step, steps }) {
  const low = Number(min), size = Number(step);
  const moved = Math.round((Number(value) - low) / size) + steps;
  const last = Math.floor((Number(max) - low) / size + 1e-9);
  return Number((low + clamp(moved, 0, last) * size).toFixed(Math.max(decimals(step), decimals(min))));
}

/** Shift+Arrow moves ten steps. Plain arrows, Home and End stay with the browser, so they return 0 here. */
export function bigStep({ key, shiftKey, rtl = false }) {
  if (!shiftKey) return 0;
  if (key === 'ArrowUp') return 10;
  if (key === 'ArrowDown') return -10;
  if (key === 'ArrowRight') return rtl ? -10 : 10;
  if (key === 'ArrowLeft') return rtl ? 10 : -10;
  return 0;
}
