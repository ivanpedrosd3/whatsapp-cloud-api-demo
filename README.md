# WhatsApp Cloud API Integration Demo

Original mock-first backend for fictional order notifications. It demonstrates idempotent REST requests, durable MySQL outbox/inbox processing, raw-body webhook signatures and delivery-state tracking.

**Status:** validated mock-first demonstration. The isolated Docker suite passed all 14 tests and the complete delivery-state flow; the dependency audit reported zero vulnerabilities on December 17, 2026. No live Meta integration or public deployment has been performed.

## Stack

Node.js 26, Express, Zod, MySQL 8.4, Docker Compose, Node's built-in test runner and Supertest. The codebase uses original implementation and fictional order data.

## Architecture

See [architecture](docs/ARCHITECTURE.md), [threat model](docs/THREAT_MODEL.md), and [OpenAPI](docs/openapi.yaml). The API validates and persists an outgoing request + job atomically. Workers claim jobs and process signed callbacks. External uncertain outcomes are not automatically retried.

## Local run (requires working Docker)

```sh
node scripts/setup.js
docker compose up --build
```

In another terminal, from this project directory:

```sh
npm run demo
```

The setup script generates unique private keys in .env; it refuses to overwrite an existing file. The API binds to localhost on the host. The demo submits a fictional order and polls until the mock reports READ. Stop with `docker compose down`. To reset only this project's disposable data, run `docker compose down -v` (deletes its database).

The isolated validation workflow was successfully tested; the regular Compose deployment commands above were not independently executed.

## Example API

```http
POST /api/v1/messages
Authorization: Bearer <local-demo-key>
Idempotency-Key: demo-order-1042
Content-Type: application/json

{"recipientAlias":"demo-customer","template":"order_update","language":"en_US","parameters":["DEMO-1042"]}
```

Expected HTTP 202 with an ID, MOCK mode and QUEUED status. Read `GET /api/v1/messages/:id` and `GET /api/v1/messages/:id/events`. The webhook route verifies subscription challenge and signed callback bytes. It acknowledges only after the database transaction commits.

## Modes

- **MOCK:** default; no outbound network calls. Deterministic fake provider ID and signed synthetic callbacks. No claim of WhatsApp delivery.
- **META_TEST:** adapter exists with fixed Graph host, explicitly configured test template and alias mapped to one controlled recipient. External testing requires separate authorization and validation of current Meta test setup. No production mode. Never use business/customer credentials or recipients.

## Verification

```sh
npm ci --ignore-scripts
npm run check
npm run lint
npm run test:unit
npm run test:http
```

For MySQL integration, create a fresh disposable MySQL 8.4 schema ending in `_test`, supply the environment variables from .env.example (including generated fixture keys), and run `npm run test:integration`. Do not reuse a database; the suite refuses to run if messages already exist. The CI workflow is defined but has never been run remotely.

## Full isolated G2 validation

Run this from the project directory in a terminal with access to Docker:

```sh
sh scripts/validate.sh
```

The validation uses a unique Docker Compose project name, an ephemeral MySQL test schema, synthetic fixture credentials, and no host ports. It runs syntax, lint, unit and HTTP tests, MySQL integration, and the complete MOCK flow. It removes only its own containers/network/volumes when finished. The validation image may need to download public dependencies and public base images. Do not use this command with real data. Docker access and local testing inside the container are required.

## Boundaries

This is a local, mock-first demonstration, not a production messaging service. No mass sends, campaigns, real customer information or public administration. Test evidence and known gaps are documented in [verification](docs/VERIFICATION.md).

## License

Original project code is available under the [MIT License](LICENSE). Dependencies retain their respective licenses.
