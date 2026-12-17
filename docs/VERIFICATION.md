# Verification report

## Validated scope

The mock-first demonstration was validated on December 17, 2026 using the isolated Docker Compose harness with Node.js 26.5.0 and MySQL 8.4.13. All data and credentials used in the harness were synthetic, and no messages were sent through the live Meta API.

| Check | Observed result |
| --- | --- |
| Clean validation image build | Passed |
| JavaScript syntax and ESLint | Passed |
| Unit, provider-contract and HTTP tests | 13 passed; 0 failed |
| MySQL integration | 1 passed; 0 failed |
| End-to-end mock flow | QUEUED → SENDING → ACCEPTED → SENT → DELIVERED → READ |
| npm dependency audit | 0 vulnerabilities reported after remediation |
| Dependency license metadata | Identified for all locked entries |
| External Meta test | Not performed |
| Remote CI | Not yet verified |

The integration test exercises transactional enqueue, concurrent idempotency, guarded job leases, signature-verified callback ingestion, deduplication and out-of-order status events. The application tests also cover authentication, validation, signature rejection, retry limits and uncertain provider outcomes.

The development toolchain was upgraded to ESLint 10.17.0, cross-spawn 7.1.2 and minimatch 11.0.15; a clean audit and the complete isolated runtime suite passed afterward. The result is a point-in-time observation, not a guarantee against future vulnerabilities.

## Reproduce

```sh
npm ci --ignore-scripts
npm audit --audit-level=low
sh scripts/validate.sh
```

The final command uses its own Docker Compose project and disposable database, publishes no host ports and sends no external messages. It runs syntax checks, lint, unit/HTTP tests, a MySQL integration test and the complete mock flow.

## Limitations

- The optional Meta test adapter has contract tests using synthetic HTTP responses; it has not been exercised against an external Meta account.
- The project is a demonstration, not a production messaging platform.
- No remote deployment is required.
