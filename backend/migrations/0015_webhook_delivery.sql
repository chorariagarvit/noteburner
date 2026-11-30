-- Migration 0015: Webhook delivery
-- A signing secret per webhook (stored encrypted when TOTP_ENCRYPTION_KEY is set) and a queue of
-- deliveries, so a failed delivery can be retried by the hourly job.

ALTER TABLE webhooks ADD COLUMN secret TEXT;

-- Webhooks created before delivery existed have no secret and are never delivered to; switch them off so they show as inactive
UPDATE webhooks SET active = 0 WHERE secret IS NULL;

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,                 -- JSON body that is sent (and signed)
  status TEXT NOT NULL DEFAULT 'pending', -- pending | delivered | failed
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,      -- ms since epoch
  last_status INTEGER,                   -- HTTP status of the last attempt (null: no response)
  last_error TEXT,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id);
