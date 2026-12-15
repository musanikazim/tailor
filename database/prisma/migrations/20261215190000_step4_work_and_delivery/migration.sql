-- One transaction, so a failure leaves nothing half done.
BEGIN;

-- CreateEnum
CREATE TYPE "stage_position" AS ENUM ('before_stitching', 'after_stitching');

-- AlterEnum: "submitted" becomes "in_progress" (decision C2). The check that
-- ties the receipt number to the status names the old type, so it is dropped
-- here and added again below.
ALTER TABLE orders DROP CONSTRAINT orders_number_on_submit;
CREATE TYPE "order_status_new" AS ENUM ('draft', 'in_progress', 'ready', 'partly_delivered', 'closed', 'cancelled');
ALTER TABLE "public"."orders" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "orders" ALTER COLUMN "status" TYPE "order_status_new" USING ((CASE WHEN "status"::text = 'submitted' THEN 'in_progress' ELSE "status"::text END)::"order_status_new");
ALTER TYPE "order_status" RENAME TO "order_status_old";
ALTER TYPE "order_status_new" RENAME TO "order_status";
DROP TYPE "public"."order_status_old";
ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'draft';

-- AlterEnum: a new type rather than ADD VALUE, so the checks below can use
-- 'in_stage' in the same transaction.
CREATE TYPE "piece_status_new" AS ENUM ('assigned', 'in_stitching', 'in_stage', 'stitched', 'awaiting_trial', 'finalized', 'alteration_required', 'ready_for_delivery', 'delivered', 'on_hold', 'cancelled');
ALTER TABLE "pieces" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "pieces" ALTER COLUMN "status" TYPE "piece_status_new" USING ("status"::text::"piece_status_new");
ALTER TABLE "pieces" ALTER COLUMN "held_from_status" TYPE "piece_status_new" USING ("held_from_status"::text::"piece_status_new");
ALTER TYPE "piece_status" RENAME TO "piece_status_old";
ALTER TYPE "piece_status_new" RENAME TO "piece_status";
DROP TYPE "piece_status_old";
ALTER TABLE "pieces" ALTER COLUMN "status" SET DEFAULT 'assigned';

-- AlterTable
ALTER TABLE "pieces" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "delivered_at" TIMESTAMPTZ(3),
ADD COLUMN     "finalized_at" TIMESTAMPTZ(3),
ADD COLUMN     "held_from_stage_id" UUID,
ADD COLUMN     "stage_id" UUID;

-- CreateTable
CREATE TABLE "workflow_stages" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "built_in" BOOLEAN NOT NULL,
    "name_en" TEXT,
    "name_ur" TEXT,
    "position" "stage_position",
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "default_user_id" UUID,
    "default_role_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "workflow_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alterations" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "piece_id" UUID NOT NULL,
    "request_text" TEXT NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '{}',
    "due_date" DATE NOT NULL,
    "trial_date" DATE,
    "charge" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "from_status" "piece_status" NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "alterations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "piece_events" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "piece_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "from_status" "piece_status",
    "to_status" "piece_status" NOT NULL,
    "from_stage_id" UUID,
    "to_stage_id" UUID,
    "stitched_by" TEXT,
    "from_assignee_id" UUID,
    "assignee_id" UUID,
    "reason" TEXT,
    "user_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "piece_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workflow_stages_shop_id_id_key" ON "workflow_stages"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_stages_shop_id_key_key" ON "workflow_stages"("shop_id", "key");

-- CreateIndex
CREATE INDEX "alterations_piece_id_idx" ON "alterations"("piece_id");

-- CreateIndex
CREATE UNIQUE INDEX "alterations_shop_id_id_key" ON "alterations"("shop_id", "id");

-- CreateIndex
CREATE INDEX "piece_events_piece_id_at_idx" ON "piece_events"("piece_id", "at");

-- CreateIndex
CREATE INDEX "piece_events_shop_id_stitched_by_idx" ON "piece_events"("shop_id", "stitched_by");

-- CreateIndex
CREATE INDEX "pieces_shop_id_status_idx" ON "pieces"("shop_id", "status");

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_shop_id_stage_id_fkey" FOREIGN KEY ("shop_id", "stage_id") REFERENCES "workflow_stages"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alterations" ADD CONSTRAINT "alterations_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "orders"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alterations" ADD CONSTRAINT "alterations_shop_id_piece_id_fkey" FOREIGN KEY ("shop_id", "piece_id") REFERENCES "pieces"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "piece_events" ADD CONSTRAINT "piece_events_shop_id_piece_id_fkey" FOREIGN KEY ("shop_id", "piece_id") REFERENCES "pieces"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written below: checks, the one-open-alteration rule, row security,
-- grants and the built-in stages for existing shops.

ALTER TABLE orders
  ADD CONSTRAINT orders_number_on_submit CHECK (
    (status = 'draft' AND receipt_no IS NULL AND receipt_key IS NULL AND booked_at IS NULL)
    OR (status <> 'draft' AND receipt_no IS NOT NULL AND receipt_key IS NOT NULL AND booked_at IS NOT NULL));

-- Built-in stages have fixed keys and no name or position of their own.
-- Added stages need an English name and a position around stitching.
ALTER TABLE workflow_stages
  ADD CONSTRAINT workflow_stages_kind CHECK (
    (built_in AND key IN ('stitching', 'trial', 'finishing', 'delivery') AND position IS NULL)
    OR (NOT built_in AND key LIKE 'custom-%' AND position IS NOT NULL AND length(trim(name_en)) > 0)),
  ADD CONSTRAINT workflow_stages_user_fkey FOREIGN KEY (shop_id, default_user_id) REFERENCES users (shop_id, id),
  ADD CONSTRAINT workflow_stages_role_fkey FOREIGN KEY (shop_id, default_role_id) REFERENCES roles (shop_id, id);

ALTER TABLE pieces
  ADD CONSTRAINT pieces_stage CHECK ((status = 'in_stage') = (stage_id IS NOT NULL)),
  ADD CONSTRAINT pieces_hold CHECK ((status = 'on_hold') = (held_from_status IS NOT NULL)),
  ADD CONSTRAINT pieces_cancelled CHECK (status <> 'cancelled' OR (
    cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL
    AND cancel_charge IS NOT NULL AND fabric_returned IS NOT NULL)),
  ADD CONSTRAINT pieces_held_stage_fkey FOREIGN KEY (shop_id, held_from_stage_id) REFERENCES workflow_stages (shop_id, id),
  ADD CONSTRAINT pieces_assignee_fkey FOREIGN KEY (shop_id, assignee_id) REFERENCES users (shop_id, id);

-- One open alteration per piece (TSD alterations).
CREATE UNIQUE INDEX alterations_one_open ON alterations (piece_id) WHERE completed_at IS NULL;

ALTER TABLE alterations
  ADD CONSTRAINT alterations_charge CHECK (charge >= 0),
  ADD CONSTRAINT alterations_request CHECK (length(trim(request_text)) > 0),
  ADD CONSTRAINT alterations_dates CHECK (trial_date IS NULL OR trial_date <= due_date);

ALTER TABLE piece_events
  ADD CONSTRAINT piece_events_order_fkey FOREIGN KEY (shop_id, order_id) REFERENCES orders (shop_id, id);

DO $$
DECLARE
  shop_table text;
BEGIN
  FOREACH shop_table IN ARRAY ARRAY['workflow_stages', 'alterations', 'piece_events']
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

-- Stages are switched off, never deleted. An alteration is closed by setting
-- completed_at. Piece events are add only (WRK-3).
GRANT SELECT, INSERT, UPDATE ON workflow_stages, alterations TO tailor_app;
GRANT SELECT, INSERT ON piece_events TO tailor_app;

-- Built-in stages for shops that already exist, with the starter roles as
-- their default queues. New shops get the same from insertStarterStages.
INSERT INTO workflow_stages (id, shop_id, key, built_in, sort_order, default_role_id)
SELECT gen_random_uuid(), s.id, stage.key, true, stage.sort_order,
       (SELECT r.id FROM roles r WHERE r.shop_id = s.id AND r.starter_key = stage.role_key LIMIT 1)
FROM shops s
CROSS JOIN (VALUES ('stitching', 1, 'tailor'), ('trial', 2, 'counter_staff'),
                   ('finishing', 3, 'counter_staff'), ('delivery', 4, 'delivery'))
  AS stage (key, sort_order, role_key);

COMMIT;
