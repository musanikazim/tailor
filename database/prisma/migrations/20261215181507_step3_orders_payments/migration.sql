-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('draft', 'submitted');

-- CreateEnum
CREATE TYPE "piece_status" AS ENUM ('assigned', 'in_stitching', 'stitched', 'awaiting_trial', 'finalized', 'alteration_required', 'ready_for_delivery', 'delivered', 'on_hold', 'cancelled');

-- CreateEnum
CREATE TYPE "payment_type" AS ENUM ('payment', 'refund', 'reversal');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('cash', 'bank_transfer', 'card', 'mobile_wallet', 'other');

-- DropForeignKey
ALTER TABLE "customers" DROP CONSTRAINT "customers_guardian_fkey";

-- DropForeignKey
ALTER TABLE "customers" DROP CONSTRAINT "customers_merged_into_fkey";

-- DropIndex
DROP INDEX "customers_name_trgm_idx";

-- CreateTable
CREATE TABLE "number_series" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "separator" TEXT NOT NULL,
    "length" INTEGER NOT NULL,
    "start_number" INTEGER NOT NULL,
    "next_number" INTEGER NOT NULL,
    "suffix" TEXT NOT NULL,
    "suffix_value" TEXT NOT NULL,
    "yearly_restart" BOOLEAN NOT NULL,
    "year" INTEGER NOT NULL,
    "prefix_key" TEXT NOT NULL,
    "suffix_key" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "number_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'draft',
    "receipt_no" TEXT,
    "receipt_key" TEXT,
    "series_id" UUID,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "booked_at" TIMESTAMPTZ(3),
    "trial_date" DATE,
    "delivery_date" DATE,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paid" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "advance_amount" DECIMAL(12,2),
    "advance_method" "payment_method",
    "advance_reference" TEXT,
    "notes" TEXT,
    "copied_from_id" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "deleted_reason" TEXT,
    "created_by_id" UUID,
    "submitted_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_lines" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "form_version_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "charge_per_piece" DECIMAL(12,2) NOT NULL,
    "measurements" JSONB NOT NULL DEFAULT '{}',
    "choices" JSONB NOT NULL DEFAULT '{}',
    "instructions" TEXT,
    "trial_date" DATE,
    "delivery_date" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pieces" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "piece_no" INTEGER NOT NULL,
    "status" "piece_status" NOT NULL DEFAULT 'assigned',
    "held_from_status" "piece_status",
    "assignee_id" UUID,
    "stitched_by" TEXT,
    "fabric_file_id" UUID,
    "fabric_note" TEXT,
    "cancel_charge" DECIMAL(12,2),
    "fabric_returned" BOOLEAN,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "pieces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_revisions" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "user_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "type" "payment_type" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "payment_method",
    "reference" TEXT,
    "reason" TEXT,
    "reverses_id" UUID,
    "branch_id" UUID NOT NULL,
    "user_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_prints" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "user_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_prints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "number_series_shop_id_prefix_key_suffix_key_idx" ON "number_series"("shop_id", "prefix_key", "suffix_key");

-- CreateIndex
CREATE UNIQUE INDEX "number_series_shop_id_id_key" ON "number_series"("shop_id", "id");

-- CreateIndex
CREATE INDEX "orders_shop_id_branch_id_status_idx" ON "orders"("shop_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "orders_shop_id_delivery_date_idx" ON "orders"("shop_id", "delivery_date");

-- CreateIndex
CREATE INDEX "orders_shop_id_customer_id_idx" ON "orders"("shop_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_shop_id_id_key" ON "orders"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_shop_id_receipt_key_key" ON "orders"("shop_id", "receipt_key");

-- CreateIndex
CREATE INDEX "order_lines_order_id_idx" ON "order_lines"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_lines_shop_id_id_key" ON "order_lines"("shop_id", "id");

-- CreateIndex
CREATE INDEX "pieces_shop_id_assignee_id_status_idx" ON "pieces"("shop_id", "assignee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pieces_shop_id_id_key" ON "pieces"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "pieces_line_id_piece_no_key" ON "pieces"("line_id", "piece_no");

-- CreateIndex
CREATE UNIQUE INDEX "order_revisions_order_id_revision_key" ON "order_revisions"("order_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "payments_reverses_id_key" ON "payments"("reverses_id");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX "payments_shop_id_branch_id_at_idx" ON "payments"("shop_id", "branch_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_shop_id_id_key" ON "payments"("shop_id", "id");

-- CreateIndex
CREATE INDEX "receipt_prints_order_id_kind_idx" ON "receipt_prints"("order_id", "kind");

-- CreateIndex
CREATE INDEX "outbox_events_processed_at_sequence_idx" ON "outbox_events"("processed_at", "sequence");

-- AddForeignKey
ALTER TABLE "number_series" ADD CONSTRAINT "number_series_shop_id_branch_id_fkey" FOREIGN KEY ("shop_id", "branch_id") REFERENCES "branches"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_branch_id_fkey" FOREIGN KEY ("shop_id", "branch_id") REFERENCES "branches"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "orders"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_shop_id_form_version_id_fkey" FOREIGN KEY ("shop_id", "form_version_id") REFERENCES "form_versions"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "orders"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_shop_id_line_id_fkey" FOREIGN KEY ("shop_id", "line_id") REFERENCES "order_lines"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_revisions" ADD CONSTRAINT "order_revisions_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "orders"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "orders"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_prints" ADD CONSTRAINT "receipt_prints_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "orders"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- Hand-written SQL
-- Prisma cannot express the rules below.

-- A branch has one active number series at a time.
CREATE UNIQUE INDEX number_series_one_active
  ON number_series (shop_id, branch_id) WHERE active;

ALTER TABLE number_series
  ADD CONSTRAINT number_series_length CHECK (length BETWEEN 1 AND 10),
  ADD CONSTRAINT number_series_start CHECK (start_number >= 1 AND next_number >= start_number),
  ADD CONSTRAINT number_series_no_key_mark CHECK (position('|' in prefix) = 0 AND position('|' in suffix_value) = 0);

-- A submitted order always has its number. A draft never has one.
ALTER TABLE orders
  ADD CONSTRAINT orders_number_on_submit CHECK (
    (status = 'draft' AND receipt_no IS NULL AND receipt_key IS NULL AND booked_at IS NULL)
    OR (status <> 'draft' AND receipt_no IS NOT NULL AND receipt_key IS NOT NULL AND booked_at IS NOT NULL)),
  ADD CONSTRAINT orders_amounts CHECK (discount >= 0 AND total >= 0 AND (advance_amount IS NULL OR advance_amount > 0)),
  ADD CONSTRAINT orders_dates CHECK (trial_date IS NULL OR delivery_date IS NULL OR trial_date <= delivery_date),
  ADD CONSTRAINT orders_series_fkey FOREIGN KEY (shop_id, series_id) REFERENCES number_series (shop_id, id),
  ADD CONSTRAINT orders_copied_from_fkey FOREIGN KEY (shop_id, copied_from_id) REFERENCES orders (shop_id, id);

ALTER TABLE order_lines
  ADD CONSTRAINT order_lines_quantity CHECK (quantity >= 1),
  ADD CONSTRAINT order_lines_charge CHECK (charge_per_piece >= 0);

ALTER TABLE pieces
  ADD CONSTRAINT pieces_piece_no CHECK (piece_no >= 1),
  ADD CONSTRAINT pieces_cancel_charge CHECK (cancel_charge IS NULL OR cancel_charge >= 0);

-- Amounts are always positive. Only a reversal points at another entry, and it
-- must be an entry of the same shop.
ALTER TABLE payments
  ADD CONSTRAINT payments_amount CHECK (amount > 0),
  ADD CONSTRAINT payments_reversal CHECK ((type = 'reversal') = (reverses_id IS NOT NULL)),
  ADD CONSTRAINT payments_method CHECK (type = 'reversal' OR method IS NOT NULL),
  ADD CONSTRAINT payments_reverses_fkey FOREIGN KEY (shop_id, reverses_id) REFERENCES payments (shop_id, id);

ALTER TABLE receipt_prints
  ADD CONSTRAINT receipt_prints_kind CHECK (kind IN ('customer', 'tailor'));

-- Only a draft can be erased (ORD-5). A submitted order is hidden instead,
-- so its number is never reused (NUM-3).
CREATE FUNCTION refuse_submitted_order_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'A submitted order cannot be erased' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER orders_only_drafts_erased
  BEFORE DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION refuse_submitted_order_delete();

DO $$
DECLARE
  shop_table text;
BEGIN
  FOREACH shop_table IN ARRAY ARRAY['number_series', 'orders', 'order_lines', 'pieces',
    'order_revisions', 'payments', 'receipt_prints', 'outbox_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', shop_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', shop_table);
    EXECUTE format(
      'CREATE POLICY shop_isolation ON %I TO tailor_app
         USING (shop_id = current_shop_id())
         WITH CHECK (shop_id = current_shop_id())',
      shop_table);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON number_series, pieces, outbox_events TO tailor_app;
-- Drafts and their lines can be erased; the trigger above protects submitted orders.
GRANT SELECT, INSERT, UPDATE, DELETE ON orders, order_lines TO tailor_app;
-- Revisions, payments and prints are add only (ORD-7, PAY-7, RCP-5).
GRANT SELECT, INSERT ON order_revisions, payments, receipt_prints TO tailor_app;
GRANT USAGE ON SEQUENCE outbox_events_sequence_seq TO tailor_app;
