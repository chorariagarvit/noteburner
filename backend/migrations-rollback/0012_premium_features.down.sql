-- Undo 0012: plans, subscriptions and usage are removed.
DROP TABLE IF EXISTS premium_usage;
DROP TABLE IF EXISTS user_subscriptions;
DROP TABLE IF EXISTS premium_plans;
-- Forget that 0012 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0012_premium_features.sql';
