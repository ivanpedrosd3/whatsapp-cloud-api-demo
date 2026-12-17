#!/bin/sh
set -eu

if [ "${PROVIDER_MODE:-}" != MOCK ] || [ "${DB_NAME:-}" != whatsapp_demo_test ] || [ "${DB_HOST:-}" != db ]; then
  printf '%s\n' 'Refusing to validate against anything except the isolated MOCK test database.' >&2
  exit 1
fi

printf '\n=== G2: syntax and lint ===\n'
npm run check
npm run lint
printf '\n=== G2: unit and HTTP tests ===\n'
npm test
printf '\n=== G2: disposable MySQL integration ===\n'
npm run test:integration
printf '\n=== G2: complete mock API/worker flow ===\n'
node src/server.js &
api_pid=$!
node src/worker.js &
worker_pid=$!
cleanup() {
  kill "$api_pid" "$worker_pid" 2>/dev/null || true
  wait "$api_pid" 2>/dev/null || true
  wait "$worker_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Wait for the local API without printing any secrets.
node --input-type=module - <<'JS'
import { setTimeout as sleep } from 'node:timers/promises';
for (let n = 0; n < 40; n++) {
  try {
    const res = await fetch('http://127.0.0.1:3000/health/ready', { signal: AbortSignal.timeout(1000) });
    if (res.ok) process.exit(0);
  } catch {}
  await sleep(500);
}
throw Error('API readiness timeout');
JS
npm run demo
printf '\nG2 runtime checks passed. Dependency audit, licensing and review still required.\n'
