CREATE TABLE IF NOT EXISTS messages (
 id CHAR(36) PRIMARY KEY, mode VARCHAR(16) NOT NULL, recipient_alias VARCHAR(64) NOT NULL,
 template VARCHAR(80) NOT NULL, language VARCHAR(16) NOT NULL, parameters_json JSON NOT NULL,
 status VARCHAR(16) NOT NULL, provider_message_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
 created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL, last_status_at DATETIME(3) NOT NULL,
 UNIQUE KEY provider_message (mode, provider_message_id)
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
 scope VARCHAR(32) NOT NULL, request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, request_hash CHAR(64) NOT NULL,
 message_id CHAR(36) NOT NULL, PRIMARY KEY (scope, request_key), FOREIGN KEY (message_id) REFERENCES messages(id)
);
CREATE TABLE IF NOT EXISTS outbox_jobs (
 id CHAR(36) PRIMARY KEY, message_id CHAR(36) NOT NULL UNIQUE, state VARCHAR(16) NOT NULL,
 attempt_count INT NOT NULL DEFAULT 0, next_attempt_at DATETIME(3) NOT NULL, lease_until DATETIME(3) NULL,
 claim_token CHAR(36) NULL, sanitized_error_code VARCHAR(64) NULL,
 created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
 INDEX ready_jobs(state, next_attempt_at), FOREIGN KEY (message_id) REFERENCES messages(id)
);
CREATE TABLE IF NOT EXISTS inbox_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, mode VARCHAR(16) NOT NULL, event_key CHAR(64) NOT NULL,
 provider_message_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, status VARCHAR(16) NOT NULL,
 occurred_at DATETIME(3) NOT NULL, state VARCHAR(16) NOT NULL DEFAULT 'PENDING', attempt_count INT NOT NULL DEFAULT 0,
 next_attempt_at DATETIME(3) NOT NULL, created_at DATETIME(3) NOT NULL,
 UNIQUE KEY event_identity(mode,event_key), INDEX ready_events(state,next_attempt_at), INDEX provider_lookup(mode,provider_message_id)
);
CREATE TABLE IF NOT EXISTS message_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, message_id CHAR(36) NOT NULL,
 event_type VARCHAR(32) NOT NULL, event_key VARCHAR(80) NULL, occurred_at DATETIME(3) NOT NULL,
 recorded_at DATETIME(3) NOT NULL, metadata JSON NULL,
 UNIQUE KEY event_identity(message_id,event_key), FOREIGN KEY (message_id) REFERENCES messages(id)
);
