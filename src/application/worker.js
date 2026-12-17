import { syntheticCallback, sign } from '../domain/messages.js';
export async function processOutbox(repo, provider, config, { now = () => new Date(), random = Math.random, dispatch = null } = {}) {
  const job = await repo.claim(now(), config.mode);
  if (!job) return false;
  let result;
  try { result = await provider.send(job.message); }
  catch (error) {
    const code = ['NETWORK_OUTCOME_UNKNOWN','RATE_LIMIT','PROVIDER_REJECTED','PROVIDER_OUTCOME_UNKNOWN','INVALID_PROVIDER_RESPONSE','UNAUTHORIZED_DESTINATION'].includes(error.code) ? error.code : 'SEND_ERROR';
    const kind = error.kind === 'permanent' ? 'permanent' : error.kind === 'retry' ? 'retry' : 'uncertain';
    const retry = kind === 'retry' && job.attempt < 4;
    const delay = Math.max(Math.min(60000, 1000 * 2 ** (job.attempt - 1)) + Math.floor(random() * 1000), Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 0);
    await repo.finish(job, { status: retry ? 'QUEUED' : kind === 'uncertain' ? 'UNCERTAIN' : 'FAILED',
      code, nextAttempt: new Date(now().valueOf() + delay) }, now());
    return true;
  }
  // Persist signed mock callbacks before the provider ID is linked so the inbox cannot lose
  // the callback if the process stops just after acceptance.
  if (config.mode === 'MOCK' && dispatch) {
    const stamp = Math.floor(now().valueOf() / 1000);
    for (const status of ['SENT','DELIVERED','READ']) {
      const raw = Buffer.from(JSON.stringify(syntheticCallback(result.providerId, status, stamp, config.phoneId)));
      await dispatch(raw, sign(raw, config.webhookSecret));
    }
  }
  await repo.finish(job, { status: 'ACCEPTED', providerId: result.providerId }, now());
  return true;
}
