-- Counting a webhook's recent and pending deliveries must not read all of its rows; the health figures filter by age
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_hook_created ON webhook_deliveries(webhook_id, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_hook_status ON webhook_deliveries(webhook_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);
