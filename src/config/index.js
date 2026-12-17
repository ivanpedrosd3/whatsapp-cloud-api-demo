export function config(env = process.env) {
  const mode = env.PROVIDER_MODE || 'MOCK';
  if (!['MOCK', 'META_TEST'].includes(mode)) throw new Error('Unsupported provider mode');
  const required = (name) => {
    if (!env[name] || env[name].length < 16) throw new Error('Missing or short ' + name);
    return env[name];
  };
  const apiKey = required('DEMO_API_KEY');
  const verifyToken = required('WEBHOOK_VERIFY_TOKEN');
  const webhookSecret = required(mode === 'MOCK' ? 'MOCK_WEBHOOK_SECRET' : 'META_APP_SECRET');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const base = {
    mode, apiKey, verifyToken, webhookSecret, port,
    host: env.HOST || '127.0.0.1',
    db: { host: env.DB_HOST || '127.0.0.1', port: Number(env.DB_PORT || 3306),
      user: env.DB_USER || 'demo', password: required('DB_PASSWORD'),
      database: env.DB_NAME || 'whatsapp_demo', timezone: 'Z', connectionLimit: 8 },
    phoneId: 'mock-phone'
  };
  if (mode === 'META_TEST') {
    if (env.META_TEST_ENABLED !== 'true') throw new Error('Meta test requires explicit opt-in');
    const token = required('META_ACCESS_TOKEN');
    if (!/^\d{6,25}$/.test(env.META_PHONE_ID || '') || !/^\d{8,15}$/.test(env.META_TEST_RECIPIENT || '') ||
        !/^v\d{1,3}\.\d+$/.test(env.META_GRAPH_VERSION || '') ||
        !/^[a-z0-9_]{1,80}$/.test(env.META_TEST_TEMPLATE || '') ||
        !/^[a-z]{2}_[A-Z]{2}$/.test(env.META_TEST_LANGUAGE || ''))
      throw new Error('Invalid Meta test configuration');
    Object.assign(base, { phoneId: env.META_PHONE_ID, token, recipient: env.META_TEST_RECIPIENT,
      graphVersion: env.META_GRAPH_VERSION, template: env.META_TEST_TEMPLATE, language: env.META_TEST_LANGUAGE });
  }
  return base;
}
