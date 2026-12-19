import { parseHandleClaim, readHandleSnapshot } from '../../../../../lib/accountHandle.js';
import { runHandleAction } from '../../../../../lib/accountHandleGateway.js';

const acceptClaim = result => {
  const snapshot = readHandleSnapshot(result);
  return snapshot?.state === 'active' && snapshot.handle ? snapshot : null;
};

export const GET = req => runHandleAction(req, {
  rpcName: 'read_own_handle_state', accept: (result, _input, setting) => readHandleSnapshot(result, setting),
});
// Assigns the generated handle, or returns the one already assigned. A name in the body is refused.
export const POST = req => runHandleAction(req, { rpcName: 'claim_own_generated_handle', parse: parseHandleClaim, accept: acceptClaim });
