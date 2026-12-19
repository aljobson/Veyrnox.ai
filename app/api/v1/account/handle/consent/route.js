import { parseHandleGrant, parseHandleRevoke, readGrantReply, readRevokeReply } from '../../../../../../lib/accountHandle.js';
import { runHandleAction } from '../../../../../../lib/accountHandleGateway.js';

export const POST = req => runHandleAction(req, {
  rpcName: 'grant_handle_public_consent', parse: parseHandleGrant, accept: readGrantReply,
  args: input => ({ p_surface: input.surface, p_expected_handle: input.expectedHandle }),
});
export const DELETE = req => runHandleAction(req, {
  rpcName: 'revoke_handle_public_consent', parse: parseHandleRevoke, accept: readRevokeReply, whenPaused: true,
  args: input => ({ p_surface: input.surface }),
});
