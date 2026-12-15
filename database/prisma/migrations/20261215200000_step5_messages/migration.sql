-- Step 5: customer messages and trial reminders.
-- Prisma does not wrap a migration in a transaction, so this file does.
BEGIN;

-- CreateEnum
CREATE TYPE "message_channel" AS ENUM ('sms', 'whatsapp', 'email');

-- CreateEnum
CREATE TYPE "message_status" AS ENUM ('queued', 'sent', 'delivered', 'failed');

-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "trial_reminder_hour" INTEGER NOT NULL DEFAULT 10;

-- CreateTable
CREATE TABLE "message_channels" (
    "shop_id" UUID NOT NULL,
    "channel" "message_channel" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "provider" TEXT NOT NULL DEFAULT 'test',
    "credentials_encrypted" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "message_channels_pkey" PRIMARY KEY ("shop_id","channel")
);

-- CreateTable
CREATE TABLE "message_templates" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "channel" "message_channel" NOT NULL,
    "language" "language" NOT NULL,
    "body" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "order_id" UUID,
    "customer_id" UUID,
    "event" TEXT NOT NULL,
    "channel" "message_channel" NOT NULL,
    "language" "language" NOT NULL,
    "recipient" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "message_status" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "provider_id" TEXT,
    "error" TEXT,
    "source_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_templates_shop_id_event_channel_language_key" ON "message_templates"("shop_id", "event", "channel", "language");

-- CreateIndex
CREATE INDEX "messages_shop_id_order_id_idx" ON "messages"("shop_id", "order_id");

-- CreateIndex
CREATE INDEX "messages_shop_id_created_at_idx" ON "messages"("shop_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "messages_shop_id_id_key" ON "messages"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_shop_id_source_key_channel_key" ON "messages"("shop_id", "source_key", "channel");


-- Hand-written below: keys, checks, row security, grants and worker functions.

ALTER TABLE shops ADD CONSTRAINT shops_trial_reminder_hour_check
  CHECK (trial_reminder_hour BETWEEN 0 AND 23);
GRANT UPDATE (trial_reminder_hour) ON shops TO tailor_app;

ALTER TABLE message_channels ADD CONSTRAINT message_channels_shop_fkey
  FOREIGN KEY (shop_id) REFERENCES shops(id);
ALTER TABLE message_templates ADD CONSTRAINT message_templates_shop_fkey
  FOREIGN KEY (shop_id) REFERENCES shops(id);
ALTER TABLE message_templates ADD CONSTRAINT message_templates_event_check
  CHECK (event IN ('order_submitted', 'trial_reminder', 'ready', 'payment_received',
                   'date_changed', 'order_cancelled'));
ALTER TABLE messages ADD CONSTRAINT messages_shop_fkey
  FOREIGN KEY (shop_id) REFERENCES shops(id);
ALTER TABLE messages ADD CONSTRAINT messages_order_fkey
  FOREIGN KEY (shop_id, order_id) REFERENCES orders(shop_id, id);
ALTER TABLE messages ADD CONSTRAINT messages_customer_fkey
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id);
ALTER TABLE messages ADD CONSTRAINT messages_attempts_check CHECK (attempts >= 0);

DO $$
DECLARE
  shop_table text;
BEGIN
  FOREACH shop_table IN ARRAY ARRAY['message_channels', 'message_templates', 'messages']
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

GRANT SELECT, INSERT, UPDATE ON message_channels, messages TO tailor_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON message_templates TO tailor_app;

-- The worker serves every shop, but row security hides each shop's rows until
-- app.shop_id is set. These functions return only the IDs it needs to know
-- which shop to open next; the work itself then runs inside that shop.
CREATE FUNCTION pending_outbox_events(max_rows integer)
  RETURNS TABLE (shop_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT e.shop_id, e.id FROM outbox_events e
        WHERE e.processed_at IS NULL ORDER BY e.sequence LIMIT max_rows $$;

CREATE FUNCTION queued_messages(max_rows integer)
  RETURNS TABLE (shop_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT m.shop_id, m.id FROM messages m
        WHERE m.status = 'queued' ORDER BY m.created_at LIMIT max_rows $$;

CREATE FUNCTION shops_for_reminders()
  RETURNS TABLE (id uuid, timezone text, trial_reminder_hour integer)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT s.id, s.timezone, s.trial_reminder_hour FROM shops s WHERE s.status = 'active' $$;

REVOKE ALL ON FUNCTION pending_outbox_events(integer), queued_messages(integer),
  shops_for_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pending_outbox_events(integer), queued_messages(integer),
  shops_for_reminders() TO tailor_app;

-- Starter role changes for shops that already exist:
-- counter staff record alterations (shop owner, 15 Dec 2026), and the owner
-- holds the new "undo last step" permission from step 4.
INSERT INTO role_permissions (shop_id, role_id, permission_key)
  SELECT r.shop_id, r.id, 'work.alter' FROM roles r WHERE r.starter_key = 'counter_staff'
  ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (shop_id, role_id, permission_key)
  SELECT r.shop_id, r.id, 'work.undo' FROM roles r WHERE r.starter_key = 'owner'
  ON CONFLICT DO NOTHING;

COMMIT;
