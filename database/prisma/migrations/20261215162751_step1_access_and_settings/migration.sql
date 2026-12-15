-- CreateEnum
CREATE TYPE "shop_status" AS ENUM ('active', 'blocked');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('active', 'blocked');

-- CreateEnum
CREATE TYPE "language" AS ENUM ('en', 'ur');

-- CreateEnum
CREATE TYPE "measurement_unit" AS ENUM ('inch', 'cm');

-- CreateTable
CREATE TABLE "shops" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "shop_status" NOT NULL DEFAULT 'active',
    "logo_file_id" UUID,
    "currency" TEXT NOT NULL DEFAULT 'PKR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "default_language" "language" NOT NULL DEFAULT 'en',
    "unit" "measurement_unit" NOT NULL DEFAULT 'inch',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admins" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "status" "user_status" NOT NULL DEFAULT 'active',
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "sessions_valid_after" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_audit_log" (
    "id" UUID NOT NULL,
    "admin_id" UUID,
    "action" TEXT NOT NULL,
    "shop_id" UUID,
    "detail" JSONB,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phones" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "email" TEXT,
    "bank_details" TEXT,
    "print_bank_details" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "language" "language",
    "status" "user_status" NOT NULL DEFAULT 'active',
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "two_step_secret" TEXT,
    "two_step_enabled" BOOLEAN NOT NULL DEFAULT false,
    "all_branches" BOOLEAN NOT NULL DEFAULT false,
    "sessions_valid_after" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "starter_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "shop_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_key")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "shop_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "user_permissions" (
    "shop_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "permission_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("user_id","permission_key")
);

-- CreateTable
CREATE TABLE "user_branches" (
    "shop_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_branches_pkey" PRIMARY KEY ("user_id","branch_id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "user_id" UUID,
    "action" TEXT NOT NULL,
    "record" TEXT NOT NULL,
    "record_id" TEXT,
    "old_value" JSONB,
    "new_value" JSONB,
    "reason" TEXT,
    "request_id" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "files" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "shop_id" UUID NOT NULL,
    "caller" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("shop_id","caller","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "shops_code_key" ON "shops"("code");

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_username_key" ON "platform_admins"("username");

-- CreateIndex
CREATE INDEX "platform_audit_log_shop_id_at_idx" ON "platform_audit_log"("shop_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "branches_shop_id_id_key" ON "branches"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_shop_id_name_key" ON "branches"("shop_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "users_shop_id_id_key" ON "users"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "users_shop_id_username_key" ON "users"("shop_id", "username");

-- CreateIndex
CREATE UNIQUE INDEX "roles_shop_id_id_key" ON "roles"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_shop_id_name_key" ON "roles"("shop_id", "name");

-- CreateIndex
CREATE INDEX "role_permissions_shop_id_idx" ON "role_permissions"("shop_id");

-- CreateIndex
CREATE INDEX "user_roles_shop_id_role_id_idx" ON "user_roles"("shop_id", "role_id");

-- CreateIndex
CREATE INDEX "user_permissions_shop_id_idx" ON "user_permissions"("shop_id");

-- CreateIndex
CREATE INDEX "user_branches_shop_id_branch_id_idx" ON "user_branches"("shop_id", "branch_id");

-- CreateIndex
CREATE INDEX "audit_log_shop_id_at_idx" ON "audit_log"("shop_id", "at");

-- CreateIndex
CREATE INDEX "notifications_shop_id_user_id_created_at_idx" ON "notifications"("shop_id", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "files_shop_id_idx" ON "files"("shop_id");

-- CreateIndex
CREATE INDEX "idempotency_keys_created_at_idx" ON "idempotency_keys"("created_at");

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_shop_id_role_id_fkey" FOREIGN KEY ("shop_id", "role_id") REFERENCES "roles"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_shop_id_user_id_fkey" FOREIGN KEY ("shop_id", "user_id") REFERENCES "users"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_shop_id_role_id_fkey" FOREIGN KEY ("shop_id", "role_id") REFERENCES "roles"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_shop_id_user_id_fkey" FOREIGN KEY ("shop_id", "user_id") REFERENCES "users"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_shop_id_user_id_fkey" FOREIGN KEY ("shop_id", "user_id") REFERENCES "users"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_shop_id_branch_id_fkey" FOREIGN KEY ("shop_id", "branch_id") REFERENCES "branches"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_shop_id_user_id_fkey" FOREIGN KEY ("shop_id", "user_id") REFERENCES "users"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- Shop separation (TSD "Separation between shops")
--
-- Every shop table has row-level security, forced even for the table owner.
-- The API sets app.shop_id at the start of each transaction with
--   SELECT set_config('app.shop_id', '<shop id>', true);
-- If it is not set, current_shop_id() is NULL and every query returns no rows.
-- =====================================================================

CREATE FUNCTION current_shop_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.shop_id', true), '')::uuid $$;

-- Tables that belong to one shop and are fully managed by the application.
DO $$
DECLARE
  shop_table text;
BEGIN
  FOREACH shop_table IN ARRAY ARRAY[
    'branches', 'users', 'roles', 'role_permissions', 'user_roles',
    'user_permissions', 'user_branches', 'notifications', 'files', 'idempotency_keys'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', shop_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', shop_table);
    EXECUTE format(
      'CREATE POLICY shop_isolation ON %I TO tailor_app
         USING (shop_id = current_shop_id())
         WITH CHECK (shop_id = current_shop_id())',
      shop_table);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO tailor_app', shop_table);
  END LOOP;
END $$;

-- Audit log: add and read only, so entries cannot be changed from the application (SEC-3).
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON audit_log TO tailor_app
  USING (shop_id = current_shop_id())
  WITH CHECK (shop_id = current_shop_id());
GRANT SELECT, INSERT ON audit_log TO tailor_app;

-- Shops: staff see and change only their own shop row. They cannot create or
-- delete shops, and cannot change the code or status (column grants below).
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE shops FORCE ROW LEVEL SECURITY;
CREATE POLICY own_shop ON shops TO tailor_app
  USING (id = current_shop_id())
  WITH CHECK (id = current_shop_id());
GRANT SELECT ON shops TO tailor_app;
GRANT UPDATE (name, logo_file_id, currency, timezone, default_language, unit, settings, updated_at, version)
  ON shops TO tailor_app;

-- Platform Admin: every shop row, but no other shop data at all.
CREATE POLICY platform_all_shops ON shops TO tailor_platform
  USING (true)
  WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON shops TO tailor_platform;
GRANT UPDATE (name, status, updated_at, version) ON shops TO tailor_platform;
GRANT SELECT, INSERT, UPDATE ON platform_admins TO tailor_platform;
GRANT SELECT, INSERT ON platform_audit_log TO tailor_platform;

-- Sign-in must find a shop by its code before the shop is known. This function
-- returns only the ID and status for one exact code, and nothing else.
CREATE FUNCTION shop_for_sign_in(shop_code text)
  RETURNS TABLE (id uuid, status shop_status)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$ SELECT s.id, s.status FROM shops s WHERE s.code = upper(shop_code) $$;
REVOKE ALL ON FUNCTION shop_for_sign_in(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION shop_for_sign_in(text) TO tailor_app;
GRANT EXECUTE ON FUNCTION current_shop_id() TO tailor_app, tailor_platform;
