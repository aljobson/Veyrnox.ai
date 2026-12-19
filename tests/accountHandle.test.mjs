import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HANDLE_SURFACES, accountHandleSetting, handleRefusal, handleUse, isMissingRpc, notOpenHandleState,
  parseHandleGrant, parseHandleClaim, parseHandleRevoke, readGrantReply, readHandleSnapshot, readRevokeReply,
} from '../lib/accountHandle.js';

const surfaces = (over = {}) => ({
  cinema: { consented: false, profile_handle: null },
  music_creator: { consented: false, profile_handle: null },
  music_collaboration: { consented: false, profile_handle: null },
  ...over,
});
const snapshot = (over = {}) => ({ ok: true, phase: 'enforced', handle: 'jan_k7m2qx', surfaces: surfaces(), ...over });

test('the setting has three values and anything else is off', () => {
  assert.equal(accountHandleSetting({}), 'off');
  for (const value of ['off', 'on', 'withdraw_only']) {
    assert.equal(accountHandleSetting({ ACCOUNT_HANDLES_ENABLED: value }), value);
    assert.equal(accountHandleSetting({ APP_RUNTIME_FLAGS: JSON.stringify({ accountHandles: value }) }), value);
  }
  for (const value of ['true', 'false', 'ON', ' on', '1', '']) assert.equal(accountHandleSetting({ ACCOUNT_HANDLES_ENABLED: value }), 'off');
  for (const value of [true, 1, 'true', ['on'], null]) assert.equal(accountHandleSetting({ APP_RUNTIME_FLAGS: JSON.stringify({ accountHandles: value }) }), 'off');
  assert.equal(accountHandleSetting({ APP_RUNTIME_FLAGS: '{bad' }), 'off');
  // A present variable decides, so `off` there cannot be overridden by the JSON switch.
  assert.equal(accountHandleSetting({ ACCOUNT_HANDLES_ENABLED: 'off', APP_RUNTIME_FLAGS: '{"accountHandles":"on"}' }), 'off');
});

test('request bodies take exact keys only', () => {
  assert.equal(parseHandleClaim({}), true);
  for (const body of [null, [], '', 1, { handle: 'alice' }, { user_id: 'x' }]) assert.equal(parseHandleClaim(body), false);
  for (const surface of HANDLE_SURFACES) {
    assert.deepEqual(parseHandleGrant({ surface, expected_handle: 'alice_1' }), { surface, expectedHandle: 'alice_1' });
    assert.deepEqual(parseHandleRevoke({ surface }), { surface });
  }
  for (const body of [null, [], {}, { surface: 'cinema' }, { surface: 'other', expected_handle: 'alice' }, { surface: 'cinema', expected_handle: 'Alice' },
    { surface: 'cinema', expected_handle: 'al' }, { surface: 'cinema', expected_handle: ['alice'] }, { surface: ['cinema'], expected_handle: 'alice' },
    { surface: 'cinema', expected_handle: 'alice\n' }, { surface: 'cinema', expected_handle: 'alice', user_id: 'x' }]) assert.equal(parseHandleGrant(body), null);
  for (const body of [null, [], {}, { surface: 'toString' }, { surface: 'cinema', expected_handle: 'alice' }]) assert.equal(parseHandleRevoke(body), null);
});

test('a database phase maps to one public state', () => {
  assert.deepEqual(readHandleSnapshot(snapshot()), { state: 'active', handle: 'jan_k7m2qx', surfaces: surfaces() });
  assert.equal(readHandleSnapshot(snapshot({ phase: 'downgraded' })).state, 'paused');
  assert.equal(readHandleSnapshot(snapshot({ handle: null })).handle, null);
  assert.deepEqual(readHandleSnapshot(snapshot({ phase: 'prepared', handle: null })), notOpenHandleState());
  // After a rollback the database may still be enforced: own status stays readable, new use does not.
  assert.equal(readHandleSnapshot(snapshot(), 'withdraw_only').state, 'paused');
  assert.equal(readHandleSnapshot(snapshot({ phase: 'prepared' }), 'withdraw_only').state, 'not_open');
});

test('a partial or malformed snapshot is never accepted, and extra fields are dropped', () => {
  const bad = [null, undefined, [], 'x', {}, snapshot({ ok: 'true' }), snapshot({ phase: 'other' }), snapshot({ phase: 'toString' }),
    snapshot({ handle: 'BAD' }), snapshot({ handle: undefined }), snapshot({ surfaces: null }), snapshot({ surfaces: surfaces({ cinema: undefined }) }),
    snapshot({ surfaces: surfaces({ cinema: { consented: 'true', profile_handle: null } }) }),
    snapshot({ surfaces: surfaces({ music_creator: { consented: true } }) }),
    snapshot({ surfaces: surfaces({ music_creator: { consented: true, profile_handle: 'a b' } }) })];
  for (const value of bad) assert.equal(readHandleSnapshot(value), null, JSON.stringify(value));
  const clean = readHandleSnapshot(snapshot({ email: 'x@y.test', surfaces: surfaces({ cinema: { consented: true, profile_handle: 'old_name', user_id: 'u' } }) }));
  assert.deepEqual(clean, { state: 'active', handle: 'jan_k7m2qx', surfaces: surfaces({ cinema: { consented: true, profile_handle: 'old_name' } }) });
});

test('consent replies must name the same surface and handle and carry a UTC time', () => {
  const at = '2026-12-19T06:00:00.000Z';
  const grant = { ok: true, surface: 'cinema', handle: 'alice_1', consented_at: at };
  assert.deepEqual(readGrantReply(grant, { surface: 'cinema', expectedHandle: 'alice_1' }), { surface: 'cinema', handle: 'alice_1', consented_at: at });
  for (const over of [{ surface: 'music_creator' }, { handle: 'other_1' }, { consented_at: null }, { consented_at: 'soon' }, { consented_at: '2026-13-40T99:00:00Z' }, { ok: 1 }]) {
    assert.equal(readGrantReply({ ...grant, ...over }, { surface: 'cinema', expectedHandle: 'alice_1' }), null);
  }
  for (const revoked_at of [at, null, '2026-12-19T06:00:00.123456+00:00']) {
    assert.deepEqual(readRevokeReply({ ok: true, surface: 'cinema', revoked_at }, { surface: 'cinema' }), { surface: 'cinema', revoked_at });
  }
  for (const value of [null, {}, { ok: true, surface: 'cinema' }, { ok: true, surface: 'music_creator', revoked_at: at }, { ok: true, surface: 'cinema', revoked_at: '2026-12-19' }]) {
    assert.equal(readRevokeReply(value, { surface: 'cinema' }), null);
  }
});

test('only a verified missing target function counts as missing', () => {
  const missing = { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.read_own_handle_state(p_auth_id) in the schema cache' } };
  assert.equal(isMissingRpc(missing, 'read_own_handle_state'), true);
  assert.equal(isMissingRpc(missing, 'claim_own_generated_handle'), false);
  for (const err of [null, new Error('x'), { status: 0, body: null }, { status: 404, body: 'PGRST202' }, { status: 500, body: missing.body },
    { status: 404, body: { code: '42883', message: missing.body.message } }, { status: 404, body: { code: 'PGRST202' } }]) {
    assert.equal(isMissingRpc(err, 'read_own_handle_state'), false);
  }
});

test('only the four exact database refusals are mapped', () => {
  const expected = { HANDLE_PUBLIC_CONSENT_REQUIRED: 'handle_consent_required', HANDLE_OWNERSHIP_VIOLATION: 'handle_not_assigned',
    HANDLE_INVALID_OR_UNAVAILABLE: 'handle_unavailable_for_use', HANDLE_PUBLICATION_DISABLED: 'handles_not_open' };
  for (const [message, code] of Object.entries(expected)) assert.equal(handleRefusal({ body: { message } }), code);
  for (const err of [null, undefined, new Error('HANDLE_OWNERSHIP_VIOLATION'), { body: null }, { body: 'HANDLE_OWNERSHIP_VIOLATION' },
    { body: { message: 'HANDLE_OWNERSHIP_VIOLATION: x' } }, { body: { message: 'toString' } }, { body: { message: ['HANDLE_OWNERSHIP_VIOLATION'] } },
    { body: { message: 'HANDLE_PREPARED_STATE_WRITE_DENIED' } }]) assert.equal(handleRefusal(err), null);
});

test('what a form does with the handle follows the state, never renames, and never assumes consent', () => {
  const state = (over, top) => ({ state: 'active', handle: 'jan_k7m2qx', surfaces: surfaces(over), ...top });
  assert.equal(handleUse(null, 'cinema').mode, 'typed');
  for (const name of ['not_open', 'paused']) assert.equal(handleUse(state({}, { state: name }), 'cinema').mode, 'typed');
  assert.deepEqual(handleUse(state({}, { handle: null }), 'cinema'), { mode: 'create', handle: null, needsConsent: true });
  assert.deepEqual(handleUse(state(), 'cinema'), { mode: 'assigned', handle: 'jan_k7m2qx', needsConsent: true });
  assert.deepEqual(handleUse(state({ cinema: { consented: true, profile_handle: null } }), 'cinema'), { mode: 'assigned', handle: 'jan_k7m2qx', needsConsent: false });
  assert.equal(handleUse(state({ cinema: { consented: true, profile_handle: null } }), 'music_creator').needsConsent, true, 'consent covers one surface');
  assert.deepEqual(handleUse(state({ music_creator: { consented: false, profile_handle: 'old_name' } }), 'music_creator'), { mode: 'existing', handle: 'old_name', needsConsent: false });
  assert.deepEqual(handleUse(state({ music_creator: { consented: false, profile_handle: 'jan_k7m2qx' } }), 'music_creator'), { mode: 'assigned', handle: 'jan_k7m2qx', needsConsent: true });
});
