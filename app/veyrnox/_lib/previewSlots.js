// How many silent previews may play at once: 2 on a phone, 6 on a wider screen. Cards ask; the shared list answers.
export const slotLimit = width => width < 640 ? 2 : 6;

/**
 * A press to play goes first, newest first; then whoever is already playing; then cards in the order they asked.
 * A card that loses its place is told before another is given it, so the limit is never passed, even briefly.
 */
export function createPreviewSlots(limitNow) {
  let members = [], turn = 0;
  const rank = member => member.forced ? 0 : member.held ? 1 : 2;
  const order = (a, b) => rank(a) - rank(b) || (a.forced ? b.turn - a.turn : a.turn - b.turn);
  function settle() {
    const chosen = new Set(members.filter(member => member.want).sort(order).slice(0, limitNow()).map(member => member.id));
    const changed = members.filter(member => member.held !== chosen.has(member.id));
    members = members.map(member => ({ ...member, held: chosen.has(member.id) }));
    for (const member of changed) if (member.held) member.notify(false);
    for (const member of changed) if (!member.held) member.notify(true);
  }
  return {
    refresh: settle,
    join(notify) {
      const id = Symbol('preview');
      members = [...members, { id, notify, want: false, forced: false, held: false, turn: 0 }];
      return {
        ask(want, forced = false) {
          const mine = members.find(member => member.id === id);
          if (!mine || (mine.want === want && mine.forced === (want && forced))) return;
          turn += 1;
          members = members.map(member => member.id === id ? { ...member, want, forced: want && forced, turn } : member);
          settle();
        },
        leave() { members = members.filter(member => member.id !== id); settle(); },
      };
    },
  };
}

const shared = createPreviewSlots(() => slotLimit(window.innerWidth));
let watching = false;
export function joinPreviewSlots(notify) {
  if (!watching) { watching = true; window.addEventListener('resize', shared.refresh); }
  return shared.join(notify);
}
