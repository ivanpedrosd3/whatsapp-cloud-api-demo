# Threat model

| Threat | Mitigation | Remaining limitation |
| --- | --- | --- |
| Forged callback | Exact raw-byte HMAC, constant-time compare, phone ID and mode checks | External Meta test contract unverified |
| Unauthorized API | Bearer key, strict catalog, localhost binding, limits | Single demo key, no tenant/RBAC |
| Duplicate sends | Transactional key/outbox, lease, guarded finish, uncertain status | No exactly-once provider guarantee |
| Replay / reordered callbacks | Unique normalized event key and monotonic status | No time-based retention policy yet |
| SSRF / arbitrary recipient | Fixed HTTPS host, validated config, alias-only input | Configuring test assets remains operator responsibility |
| Secret leakage | Generated local keys, gitignore, sanitized error responses | Audit and external secret scanner pending |
| Database outage | ACK only after commit, durable queues | No high-availability design |
| Abuse / resource exhaustion | Body limits, bounded pagination, retry cap, rate limits | In-process rate limiting; no public deployment supported |

The demo is not production-ready. Avoid real phone numbers, account assets and customer data. No public tunnel, production sending or external provider credentials are necessary for the default mock flow.
