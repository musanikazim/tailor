-- Step 6: API clients and webhooks.
-- Prisma does not wrap a migration in a transaction, so this file does.
BEGIN;

-- CreateEnum
CREATE TYPE "api_client_kind" AS ENUM ('oauth', 'api_key');

-- CreateEnum
CREATE TYPE "webhook_delivery_status" AS ENUM ('pending', 'succeeded', 'failed');

-- CreateTable
CREATE TABLE "api_clients" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "api_client_kind" NOT NULL,
    "public_id" TEXT NOT NULL,
    "secret_encrypted" TEXT,
    "secret_hash" TEXT,
    "scopes" TEXT[],
    "allowed_ips" TEXT[],
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "api_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_subscriptions" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "secret_encrypted" TEXT NOT NULL,
    "events" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "webhook_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "webhook_delivery_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_try_at" TIMESTAMPTZ(3),
    "last_status_code" INTEGER,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "api_clients_public_id_key" ON "api_clients"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_clients_shop_id_id_key" ON "api_clients"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_subscriptions_shop_id_id_key" ON "webhook_subscriptions"("shop_id", "id");

-- CreateIndex
CREATE INDEX "webhook_deliveries_status_next_try_at_idx" ON "webhook_deliveries"("status", "next_try_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_shop_id_id_key" ON "webhook_deliveries"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_subscription_id_event_id_key" ON "webhook_deliveries"("subscription_id", "event_id");

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_shop_id_subscription_id_fkey" FOREIGN KEY ("shop_id", "subscription_id") REFERENCES "webhook_subscriptions"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written below: keys, checks, row security, grants and lookup functions.

ALTER TABLE api_clients ADD CONSTRAINT api_clients_shop_fkey FOREIGN KEY (shop_id) REFERENCES shops(id);
ALTER TABLE api_clients ADD CONSTRAINT api_clients_secret_check CHECK (
  (kind = 'oauth' AND secret_encrypted IS NOT NULL AND secret_hash IS NULL) OR
  (kind = 'api_key' AND secret_hash IS NOT NULL AND secret_encrypted IS NULL));
ALTER TABLE webhook_subscriptions ADD CONSTRAINT webhook_subscriptions_shop_fkey
  FOREIGN KEY (shop_id) REFERENCES shops(id);
ALTER TABLE webhook_deliveries ADD CONSTRAINT webhook_deliveries_attempts_check CHECK (attempts >= 0);

DO $$
DECLARE
  shop_table text;
BEGIN
  FOREACH shop_table IN ARRAY ARRAY['api_clients', 'webhook_subscriptions', 'webhook_deliveries']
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

-- Clients and subscriptions are switched off or revoked, never erased, so the
-- audit log keeps pointing at them.
GRANT SELECT, INSERT, UPDATE ON api_clients, webhook_subscriptions, webhook_deliveries TO tailor_app;

-- A token or key arrives before any shop is chosen. This returns only the
-- shop and row ID of a client, never its secret or scopes.
CREATE FUNCTION api_client_lookup(client_public_id text)
  RETURNS TABLE (shop_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT c.shop_id, c.id FROM api_clients c WHERE c.public_id = client_public_id $$;

-- Deliveries waiting for an attempt, in every shop. IDs only, for the worker.
CREATE FUNCTION due_webhook_deliveries(max_rows integer)
  RETURNS TABLE (shop_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT d.shop_id, d.id FROM webhook_deliveries d
        WHERE d.status = 'pending' AND d.next_try_at <= now()
        ORDER BY d.next_try_at LIMIT max_rows $$;

REVOKE ALL ON FUNCTION api_client_lookup(text), due_webhook_deliveries(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_client_lookup(text), due_webhook_deliveries(integer) TO tailor_app;

COMMIT;
