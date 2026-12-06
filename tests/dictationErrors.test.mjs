import test from 'node:test';
import assert from 'node:assert/strict';
import { dictationErrorKey } from '../app/veyrnox/_lib/dictationErrors.mjs';
import en from '../lib/i18n/messages/app/en/chat.mjs';

test('a blocked microphone tells the user, instead of failing silently', () => {
  assert.equal(dictationErrorKey('not-allowed'), 'app.promptTools.dictationBlocked');
  assert.equal(dictationErrorKey('service-not-allowed'), 'app.promptTools.dictationBlocked');
  assert.equal(dictationErrorKey('audio-capture'), 'app.promptTools.dictationNoMicrophone');
  assert.equal(dictationErrorKey('network'), 'app.promptTools.dictationFailed');
  assert.equal(dictationErrorKey(undefined), 'app.promptTools.dictationFailed');
});

test('stopping or silence shows nothing', () => {
  assert.equal(dictationErrorKey('aborted'), null);
  assert.equal(dictationErrorKey('no-speech'), null);
});

test('every message key exists in English', () => {
  for (const code of ['not-allowed', 'audio-capture', 'network']) assert.ok(en[dictationErrorKey(code)], code);
});
