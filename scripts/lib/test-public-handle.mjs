// Acceptance fixtures run against the disposable fully replayed database.
// Exercise the same explicit handle claim and per-surface consent as production.
export async function activateTestPublicHandle(client, authId, surface) {
  const claimed = (await client.query(
    'SELECT public.claim_own_generated_handle($1) AS result',
    [authId],
  )).rows[0]?.result;
  if (!claimed?.ok || typeof claimed.handle !== 'string') {
    throw new Error(`test handle claim failed: ${JSON.stringify(claimed)}`);
  }
  const consent = (await client.query(
    'SELECT public.grant_handle_public_consent($1,$2,$3) AS result',
    [authId, surface, claimed.handle],
  )).rows[0]?.result;
  if (!consent?.ok) {
    throw new Error(`test handle consent failed: ${JSON.stringify(consent)}`);
  }
  return claimed.handle;
}

export async function eraseTestAccount(client, authId) {
  const prepared = (await client.query(
    'SELECT public.prepare_account_deletion($1) AS result',
    [authId],
  )).rows[0]?.result;
  if (!prepared?.eligible || typeof prepared.confirmation_token !== 'string') {
    throw new Error(`test account erasure was not eligible: ${JSON.stringify(prepared)}`);
  }
  const erased = (await client.query(
    'SELECT public.erase_account($1,$2) AS result',
    [authId, prepared.confirmation_token],
  )).rows[0]?.result;
  if (!erased?.ok) {
    throw new Error(`test account erasure failed: ${JSON.stringify(erased)}`);
  }
  return erased;
}
