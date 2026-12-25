const REMINDER_LEAD_DAYS = 7;
const pad = (n) => String(n).padStart(2, '0');

export function motionLink(goal) {
  return `/app/templates?collection=motion-all&goal=${encodeURIComponent(goal)}#motion-templates`;
}

// All-day dates need no time zone: both ends are local calendar days.
export function dayStamp(date) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function parseDay(value) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function escapeText(text) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function buildReminder({ title, description, eventDay, now = new Date() }) {
  const event = parseDay(eventDay);
  const lead = new Date(event.getFullYear(), event.getMonth(), event.getDate() - REMINDER_LEAD_DAYS);
  const remindOn = lead < new Date(now.getFullYear(), now.getMonth(), now.getDate()) ? event : lead;
  const end = new Date(remindOn.getFullYear(), remindOn.getMonth(), remindOn.getDate() + 1);
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const product = 'PRODID:-//Veyrnox.ai//Motion planner//EN';
  const uid = 'UID:motion-' + dayStamp(event) + '-' + stamp + '@veyrnox.ai';
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', product, 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    uid,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${dayStamp(remindOn)}`,
    `DTEND;VALUE=DATE:${dayStamp(end)}`,
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].map(foldLine).join('\r\n') + '\r\n';
}


// Calendar clients expect UTF-8 lines of at most 75 octets, including
// the space that introduces a continuation.
function foldLine(text) {
  const encoder = new TextEncoder();
  let line = '';
  let bytes = 0;
  for (const character of text) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      line += '\r\n ';
      bytes = 1;
    }
    bytes += size;
    line += character;
  }
  return line;
}
