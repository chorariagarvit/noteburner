/** What the account's plan allows: the active subscription's plan, or the free plan when there is none. */
export async function planLimitsFor(db, userId) {
  const sub = await db.prepare(`
    SELECT pp.api_calls_limit, pp.custom_urls_limit
    FROM user_subscriptions us
    JOIN premium_plans pp ON pp.id = us.plan_id
    WHERE us.user_id = ? AND us.status IN ('active', 'trialing')
      AND (us.plan_id = 'lifetime' OR us.current_period_end IS NULL OR julianday(us.current_period_end) > julianday('now'))
    ORDER BY us.created_at DESC
    LIMIT 1
  `).bind(userId).first();
  if (sub) return sub;
  const free = await db.prepare(`SELECT api_calls_limit, custom_urls_limit FROM premium_plans WHERE id = 'free'`).first();
  return free ?? { api_calls_limit: 1000, custom_urls_limit: 5 };
}
