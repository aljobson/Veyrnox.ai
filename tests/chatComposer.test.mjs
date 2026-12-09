import test from 'node:test';
import assert from 'node:assert/strict';
import { agentMode, AGENT_MODES, optionsForReplyMode, REPLY_MODES, replyMode } from '../app/veyrnox/_lib/chatComposer.js';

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
