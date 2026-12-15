-- Step 7: copying orders (ORD-8 to ORD-10).
BEGIN;

ALTER TABLE order_lines ADD COLUMN copy_source jsonb;

COMMIT;
