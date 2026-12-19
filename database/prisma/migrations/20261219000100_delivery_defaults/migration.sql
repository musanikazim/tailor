-- Only unchanged starter roles adopt the new default. Respect shop edits.
WITH granted AS (
  INSERT INTO role_permissions (shop_id, role_id, permission_key)
  SELECT shop_id, id, 'payments.deliver_with_balance'
  FROM roles WHERE starter_key IN ('counter_staff', 'delivery') AND version = 1
  ON CONFLICT DO NOTHING RETURNING shop_id, role_id
)
UPDATE roles r SET version = r.version + 1, updated_at = now()
FROM granted g WHERE r.shop_id = g.shop_id AND r.id = g.role_id;

-- Classify prior handovers without changing any monetary or piece records.
UPDATE orders o SET status = CASE
  WHEN o.paid = o.total THEN 'closed'::order_status
  WHEN o.paid > o.total THEN 'delivered_refund_due'::order_status
  WHEN o.paid > 0 THEN 'delivered_part_paid'::order_status
  ELSE 'delivered_unpaid'::order_status END,
  version = o.version + 1, updated_at = now()
WHERE o.status = 'partly_delivered'
  AND EXISTS (SELECT 1 FROM pieces p WHERE p.shop_id=o.shop_id AND p.order_id=o.id AND p.status='delivered')
  AND NOT EXISTS (SELECT 1 FROM pieces p WHERE p.shop_id=o.shop_id AND p.order_id=o.id AND p.status NOT IN ('delivered','cancelled'));
