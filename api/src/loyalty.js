import { audit } from "./util.js";

export const LOYALTY_TIERS = [
  { name: "Starter", threshold: 0, discount_percent: 0 },
  { name: "Bronze", threshold: 10, discount_percent: 2 },
  { name: "Silver", threshold: 25, discount_percent: 5 },
  { name: "Gold", threshold: 50, discount_percent: 10 },
];

export function tierForCount(count) {
  let tier = LOYALTY_TIERS[0];
  for (const candidate of LOYALTY_TIERS) {
    if (count >= candidate.threshold) tier = candidate;
  }
  return tier;
}

export async function loyaltySummary(c, userId) {
  const { rows } = await c.query(
    "SELECT qualified_order_count,current_tier FROM customer_loyalty WHERE user_id=$1",
    [userId],
  );
  const count = rows[0]?.qualified_order_count || 0;
  const tier = tierForCount(count);
  const next = LOYALTY_TIERS.find((item) => item.threshold > count);
  return {
    qualified_order_count: count,
    tier: tier.name,
    discount_percent: tier.discount_percent,
    next_tier: next?.name || null,
    next_tier_threshold: next?.threshold || null,
    orders_to_next_tier: next ? next.threshold - count : 0,
  };
}

export async function qualifyLoyalty(c, checkout) {
  const inserted = await c.query(
    "INSERT INTO loyalty_checkout_qualifications(checkout_id,user_id) VALUES($1,$2) ON CONFLICT(checkout_id) DO NOTHING RETURNING checkout_id",
    [checkout.id, checkout.user_id],
  );
  if (!inserted.rows[0]) return false;
  await c.query(
    "INSERT INTO customer_loyalty(user_id,qualified_order_count,current_tier,last_qualified_checkout_id) VALUES($1,1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET qualified_order_count=customer_loyalty.qualified_order_count+1,current_tier=$2,last_qualified_checkout_id=$3,updated_at=now()",
    [checkout.user_id, tierForCount(1).name, checkout.id],
  );
  const profile = await c.query(
    "SELECT qualified_order_count FROM customer_loyalty WHERE user_id=$1 FOR UPDATE",
    [checkout.user_id],
  );
  const count = profile.rows[0].qualified_order_count;
  const tier = tierForCount(count);
  await c.query(
    "UPDATE customer_loyalty SET current_tier=$1,tier_updated_at=CASE WHEN current_tier=$1 THEN tier_updated_at ELSE now() END,updated_at=now() WHERE user_id=$2",
    [tier.name, checkout.user_id],
  );
  await audit(c, { id: checkout.user_id }, "loyalty.order_qualified", "Checkout", checkout.id);
  return true;
}
