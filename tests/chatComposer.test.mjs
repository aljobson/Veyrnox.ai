import test from 'node:test';
import assert from 'node:assert/strict';
import { agentMode, AGENT_MODES, optionsForReplyMode, REPLY_MODES, replyMode, retainFullReplies } from '../app/veyrnox/_lib/chatComposer.js';

test('the full streamed answer survives rereads only for its own saved prefix', () => {
  const saved = { id: 'id', role: 'assistant', content: 'x'.repeat(31999), credits: 3 };
  const full = { ...saved, content: saved.content + '😀 more', credits: 0 };
  const shown = retainFullReplies([saved], [full]);
  assert.deepEqual(shown, [{ ...saved, content: full.content, partialSave: true }]);
  assert.deepEqual(retainFullReplies([saved], shown), shown);
  assert.equal(retainFullReplies([{ ...saved, content: {} }], [])[0].content, '');
  for (const other of [{ id: 'different' }, { content: 'y'.repeat(32000) }, { role: 'user' }]) {
    assert.deepEqual(retainFullReplies([saved], [{ ...full, ...other }]), [saved]);
  }
});

test('the active reply mode has a stable priority', () => {
  assert.equal(replyMode({}), REPLY_MODES.STANDARD);
  assert.equal(replyMode({ thinking: true }), REPLY_MODES.THINKING);
  assert.equal(replyMode({ thinking: true, research: true }), REPLY_MODES.RESEARCH);
});

test('standard and thinking preserve web search while deep research stands alone', () => {
  assert.deepEqual(optionsForReplyMode(REPLY_MODES.STANDARD, { thinking: true, web: true, research: false }), { thinking: false, web: true, research: false });
  assert.deepEqual(optionsForReplyMode(REPLY_MODES.THINKING, { thinking: false, web: true, research: false }), { thinking: true, web: true, research: false });
  assert.deepEqual(optionsForReplyMode(REPLY_MODES.RESEARCH, { thinking: true, web: true, research: false }), { thinking: false, web: false, research: true });
});

test('agent mode defaults to Auto and accepts only the explicit Confirm value', () => {
  assert.equal(agentMode(undefined), AGENT_MODES.AUTO);
  assert.equal(agentMode('auto'), AGENT_MODES.AUTO);
  assert.equal(agentMode('confirm'), AGENT_MODES.CONFIRM);
  assert.equal(agentMode('unsafe-value'), AGENT_MODES.AUTO);
});
