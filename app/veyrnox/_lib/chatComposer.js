import { CHAT_STORED_REPLY_MAX } from '../../../lib/chatLimits.js';

export const REPLY_MODES = Object.freeze({
  STANDARD: 'standard',
  THINKING: 'thinking',
  RESEARCH: 'research',
});

export const AGENT_MODES = Object.freeze({
  AUTO: 'auto',
  CONFIRM: 'confirm',
});

export function agentMode(value) {
  return value === AGENT_MODES.CONFIRM ? AGENT_MODES.CONFIRM : AGENT_MODES.AUTO;
}

export function replyMode(opts = {}) {
  if (opts.research === true) return REPLY_MODES.RESEARCH;
  if (opts.thinking === true) return REPLY_MODES.THINKING;
  return REPLY_MODES.STANDARD;
}

// Deep research is its own text-only run. Standard and Thinking can both keep
// Web search on, so moving between those two modes does not quietly remove it.
export function optionsForReplyMode(mode, opts = {}) {
  if (mode === REPLY_MODES.RESEARCH) return { thinking: false, web: false, research: true };
  return {
    ...opts,
    thinking: mode === REPLY_MODES.THINKING,
    research: false,
  };
}

// A completed stream may be longer than the saved copy. Keep its tail only
// for the matching message while the same conversation remains on screen.
export function retainFullReplies(saved, current) {
  const long = new Map();
  for (const m of current) {
    if (m.role === 'assistant' && m.content?.length > CHAT_STORED_REPLY_MAX) long.set(m.id, m.content);
  }
  return saved.map(m => {
    if (typeof m.content !== 'string') return { ...m, content: '' };
    const full = long.get(m.id);
    if (!full || m.role !== 'assistant' || m.content.length < CHAT_STORED_REPLY_MAX - 1 || !full.startsWith(m.content)) return m;
    return { ...m, content: full, partialSave: true };
  });
}
