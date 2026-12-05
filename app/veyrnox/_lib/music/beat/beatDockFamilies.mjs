// Instrument families offered on the prompt dock. The choice is added to the prompt text only:
// the generate request, its model and its price are unchanged. Beat parts are instrumental, so there is no vocal family.
export const DOCK_FAMILIES = Object.freeze(['drums', 'bass', 'guitar', 'keyboard', 'percussion', 'strings', 'synth', 'fx', 'brass', 'woodwinds']);
const PROMPT_TEXT = Object.freeze({
  drums: 'drum pattern', bass: 'bass line', guitar: 'guitar part', keyboard: 'keyboard part', percussion: 'percussion part', strings: 'strings part',
  synth: 'synth part', fx: 'sound effects texture', brass: 'brass part', woodwinds: 'woodwinds part',
});
export const DOCK_PROMPT_MAX = 400;

// The family goes at the end. The family text stays whole; the player's own words give way when the total is too long.
export function composeWithFamily(text, family, max = DOCK_PROMPT_MAX) {
  const own = String(text ?? '').trim();
  const add = PROMPT_TEXT[family];
  if (!add) return own.slice(0, max);
  const room = max - add.length - 2;
  if (room <= 0) return add.slice(0, max);
  return `${own.slice(0, room).trimEnd()}, ${add}`;
}
