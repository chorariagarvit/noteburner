DROP INDEX IF EXISTS idx_webhook_deliveries_hook_created;
DROP INDEX IF EXISTS idx_webhook_deliveries_hook_status;
DROP INDEX IF EXISTS idx_messages_created_at;
DELETE FROM d1_migrations WHERE name = '0025_indexes.sql';
