# Architecture

The authenticated API writes a message, idempotency key and outbox job in one MySQL transaction. An outbox worker leases jobs; provider IO occurs outside the transaction. Completion is claim-token guarded. Expired leases are marked uncertain rather than retransmitted. A raw-body HMAC-validated webhook handler writes normalized inbox events before ACK; an inbox worker applies status changes and appends history atomically. MySQL unique constraints deduplicate keys and events.

```mermaid
flowchart LR
  A[REST API] --> D[(MySQL)]
  D --> W[Outbox worker]
  W --> P{Provider}
  P --> M[Mock]
  P --> T[Meta test only]
  M --> H[Signed callback handler]
  T --> H
  H --> D
  D --> I[Inbox worker]
  I --> D
```

Mock callbacks are generated and sent through the same in-process signature validation/ingestion function before linking the provider ID; the inbox tolerates early events. The optional Meta adapter is only checked with injected fake HTTP responses. No production mode exists. The SQL adapter requires MySQL 8.4 and must be verified using the disposable-database tests before claiming a runnable release.
