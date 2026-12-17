import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export class AppError extends Error {
  constructor(status, code, message) {
    super(message); this.status = status; this.code = code;
  }
}
export const statuses = ['ACCEPTED', 'SENT', 'DELIVERED', 'READ', 'FAILED'];
const rank = { QUEUED: 0, SENDING: 1, ACCEPTED: 2, SENT: 3, DELIVERED: 4, READ: 5 };
const schema = z.strictObject({
  recipientAlias: z.literal('demo-customer'),
  template: z.literal('order_update'),
  language: z.literal('en_US'),
  parameters: z.tuple([z.string().regex(/^DEMO-[0-9]{1,12}$/)])
});
export function validateMessage(input, key) {
  const parsed = schema.safeParse(input);
  if (!parsed.success || typeof key !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(key))
    throw new AppError(400, 'INVALID_REQUEST', 'Invalid message or idempotency key');
  const value = parsed.data;
  const hash = digest(JSON.stringify(value));
  return { value, hash, key };
}
export function digest(value) { return createHash('sha256').update(value).digest('hex'); }
export function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  return timingSafeEqual(Buffer.from(digest(a), 'hex'), Buffer.from(digest(b), 'hex'));
}
export function sign(body, secret) { return 'sha256=' + createHmac('sha256', secret).update(body).digest('hex'); }
export function verifySignature(body, signature, secret) {
  return Buffer.isBuffer(body) && typeof signature === 'string' &&
    /^sha256=[a-f0-9]{64}$/.test(signature) && equalSecret(signature, sign(body, secret));
}
export function advance(current, incoming) {
  if (!statuses.includes(incoming)) return current;
  if (current === 'FAILED') return current;
  if (incoming === 'FAILED') return ['DELIVERED', 'READ'].includes(current) ? current : 'FAILED';
  if (current === 'UNCERTAIN') return incoming;
  return rank[incoming] > rank[current] ? incoming : current;
}
export function normalizeWebhook(body, mode, phoneId) {
  if (!body || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry))
    throw new AppError(400, 'INVALID_WEBHOOK', 'Invalid webhook envelope');
  const result = [];
  for (const entry of body.entry) {
    if (!Array.isArray(entry?.changes)) throw new AppError(400, 'INVALID_WEBHOOK', 'Invalid changes');
    for (const change of entry.changes) {
      if (change?.field !== 'messages') continue;
      const value = change.value;
      if (value?.metadata?.phone_number_id !== phoneId) continue;
      if (value.statuses === undefined) continue;
      if (!Array.isArray(value.statuses)) throw new AppError(400, 'INVALID_WEBHOOK', 'Invalid statuses');
      for (const item of value.statuses) {
        const status = typeof item?.status === 'string' ? item.status.toUpperCase() : '';
        const id = item?.id, timestamp = item?.timestamp;
        if (!statuses.includes(status) || typeof id !== 'string' ||
            !/^[A-Za-z0-9_.:+/=-]{1,255}$/.test(id) || !/^\d{10}$/.test(String(timestamp))) continue;
        if ((mode === 'MOCK') !== id.startsWith('mock:')) continue;
        const occurredAt = new Date(Number(timestamp) * 1000);
        if (!Number.isFinite(occurredAt.valueOf())) continue;
        result.push({ mode, providerId: id, status, occurredAt,
          key: digest(JSON.stringify([mode, id, status, String(timestamp)])) });
      }
    }
  }
  return result;
}
export function syntheticCallback(providerId, status, timestamp, phoneId = 'mock-phone') {
  return { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages',
    value: { metadata: { phone_number_id: phoneId }, statuses: [{ id: providerId, status: status.toLowerCase(), timestamp: String(timestamp) }] }
  }] }] };
}
