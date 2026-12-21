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
