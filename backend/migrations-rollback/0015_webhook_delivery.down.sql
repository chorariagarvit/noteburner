-- Undo 0015: webhooks go back to having no signing secret and no delivery queue.
DROP INDEX IF EXISTS idx_webhook_deliveries_webhook;
DROP INDEX IF EXISTS idx_webhook_deliveries_due;
DROP TABLE IF EXISTS webhook_deliveries;
ALTER TABLE webhooks DROP COLUMN secret;
-- Forget that 0015 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0015_webhook_delivery.sql';
