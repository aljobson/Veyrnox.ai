import { cuesFromReviewedScript, validateSubtitleCues } from './subtitleTranscript.js';

function seconds(raw) {
  const parts = raw.replace(',', '.').split(':').map(Number);
  return parts.reduce((time, part) => time * 60 + part, 0);
}

export function importCaptions(raw, duration) {
  const text = raw.replace(/\r/g, '').trim();
  if (!text || text.length > 50000) throw Error('size');
  let cues;
  if (text.includes('-->')) {
    cues = text.split(/\n[ \t]*\n+/).filter(block => block.includes('-->')).map(block => {
      const lines = block.split('\n');
      const index = lines.findIndex(line => line.includes('-->'));
      const match = lines[index].match(/^((?:\d+:)?[0-5]\d:[0-5]\d[.,]\d{3})\s+-->\s+((?:\d+:)?[0-5]\d:[0-5]\d[.,]\d{3})(?:\s.*)?$/);
      if (!match) throw Error('timing');
      return { start: seconds(match[1]), end: seconds(match[2]), text: lines.slice(index + 1).join(' ').trim() };
    });
  } else {
    cues = cuesFromReviewedScript(text, duration).map(({ start, end, text }) => ({ start, end, text }));
    if (cues.map(cue => cue.text).join('').replace(/\s/g, '') !== text.replace(/\s/g, '')) throw Error('length');
  }
  if (!validateSubtitleCues(cues, duration).ok) throw Error('invalid');
  return cues;
}

export function splitCaption(cue) {
  const words = cue.text.trim().split(/\s+/);
  const boundary = Math.ceil(words.length / 2);
  const mid = Math.round((Number(cue.start) + Number(cue.end)) * 500) / 1000;
  return [{ ...cue, end: mid, text: words.slice(0,boundary).join(' ') },
    { ...cue, start: mid, text: words.slice(boundary).join(' ') }];
}
