export class ProviderError extends Error {
  constructor(kind, code) { super(code); this.kind = kind; this.code = code; }
}
export class MockProvider {
  async send(message) { return { providerId: 'mock:' + message.id }; }
}
export class MetaTestProvider {
  constructor(config, fetcher = fetch) { this.config = config; this.fetcher = fetcher; }
  async send(message) {
    const c = this.config;
    if (c.mode !== 'META_TEST' || message.recipientAlias !== 'demo-customer')
      throw new ProviderError('permanent', 'UNAUTHORIZED_DESTINATION');
    const url = 'https://graph.facebook.com/' + c.graphVersion + '/' + c.phoneId + '/messages';
    let response;
    try {
      response = await this.fetcher(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: c.recipient, type: 'template',
          template: { name: c.template, language: { code: c.language },
            components: [{ type: 'body', parameters: message.parameters.map(text => ({ type: 'text', text })) }] } }) });
    } catch { throw new ProviderError('uncertain', 'NETWORK_OUTCOME_UNKNOWN'); }
    // Only explicit rate-limit rejection is retried; 5xx and unknown outcomes may have accepted a send.
    if (response.status === 429) {
      const error = new ProviderError('retry', 'RATE_LIMIT');
      const seconds = Number(response.headers.get('Retry-After'));
      if (Number.isFinite(seconds) && seconds > 0) error.retryAfterMs = Math.min(seconds * 1000, 3600000);
      throw error;
    }
    if (response.status >= 400 && response.status < 500)
      throw new ProviderError('permanent', 'PROVIDER_REJECTED');
    if (!response.ok) throw new ProviderError('uncertain', 'PROVIDER_OUTCOME_UNKNOWN');
    let data;
    try {
      const reader = response.body.getReader(); let total = 0; const chunks = [];
      for (;;) { const { done, value } = await reader.read(); if (done) break;
        total += value.byteLength; if (total > 65536) { await reader.cancel(); throw Error(); } chunks.push(value); }
      data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch { throw new ProviderError('uncertain', 'INVALID_PROVIDER_RESPONSE'); }
    const id = data?.messages?.[0]?.id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_.:+/=-]{1,255}$/.test(id) || id.startsWith('mock:'))
      throw new ProviderError('uncertain', 'INVALID_PROVIDER_RESPONSE');
    return { providerId: id };
  }
}
