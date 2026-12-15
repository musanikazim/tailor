-- CreateEnum
CREATE TYPE "gender" AS ENUM ('male', 'female', 'other');

-- CreateEnum
CREATE TYPE "field_type" AS ENUM ('measurement', 'number', 'text', 'single_choice', 'multiple_choice', 'yes_no', 'note', 'image');

-- CreateEnum
CREATE TYPE "measurement_basis" AS ENUM ('body', 'finished');

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "cnic_encrypted" TEXT,
    "cnic_hash" TEXT,
    "guardian_id" UUID,
    "gender" "gender",
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "message_consent" BOOLEAN NOT NULL DEFAULT false,
    "consent_at" TIMESTAMPTZ(3),
    "custom" JSONB NOT NULL DEFAULT '{}',
    "merged_into_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fields" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "type" "field_type" NOT NULL,
    "label_en" TEXT NOT NULL,
    "label_ur" TEXT,
    "unit" "measurement_unit",
    "basis" "measurement_basis",
    "min" DECIMAL(6,2),
    "max" DECIMAL(6,2),
    "options" JSONB NOT NULL DEFAULT '[]',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_links" (
    "shop_id" UUID NOT NULL,
    "field_id" UUID NOT NULL,
    "compatible_field_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_links_pkey" PRIMARY KEY ("field_id","compatible_field_id")
);

-- CreateTable
CREATE TABLE "forms" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_ur" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "layout" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_versions" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "form_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_ur" TEXT,
    "definition" JSONB NOT NULL,
    "layout" JSONB NOT NULL,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_by_id" UUID,

    CONSTRAINT "form_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customers_shop_id_phone_idx" ON "customers"("shop_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "customers_shop_id_id_key" ON "customers"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_shop_id_cnic_hash_key" ON "customers"("shop_id", "cnic_hash");

-- CreateIndex
CREATE UNIQUE INDEX "fields_shop_id_id_key" ON "fields"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fields_shop_id_key_key" ON "fields"("shop_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "forms_shop_id_id_key" ON "forms"("shop_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "forms_shop_id_name_en_key" ON "forms"("shop_id", "name_en");

-- CreateIndex
CREATE UNIQUE INDEX "form_versions_form_id_version_no_key" ON "form_versions"("form_id", "version_no");

-- CreateIndex
CREATE UNIQUE INDEX "form_versions_shop_id_id_key" ON "form_versions"("shop_id", "id");

-- AddForeignKey
ALTER TABLE "field_links" ADD CONSTRAINT "field_links_shop_id_field_id_fkey" FOREIGN KEY ("shop_id", "field_id") REFERENCES "fields"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_links" ADD CONSTRAINT "field_links_shop_id_compatible_field_id_fkey" FOREIGN KEY ("shop_id", "compatible_field_id") REFERENCES "fields"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_versions" ADD CONSTRAINT "form_versions_shop_id_form_id_fkey" FOREIGN KEY ("shop_id", "form_id") REFERENCES "forms"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Written by hand: links between customers, name search and row security.
-- ---------------------------------------------------------------------------

-- A guardian and a merge target are customers of the same shop.
ALTER TABLE customers
  ADD CONSTRAINT customers_guardian_fkey FOREIGN KEY (shop_id, guardian_id)
    REFERENCES customers (shop_id, id),
  ADD CONSTRAINT customers_merged_into_fkey FOREIGN KEY (shop_id, merged_into_id)
    REFERENCES customers (shop_id, id),
  ADD CONSTRAINT customers_not_own_guardian CHECK (guardian_id IS NULL OR guardian_id <> id),
  ADD CONSTRAINT customers_not_merged_into_self CHECK (merged_into_id IS NULL OR merged_into_id <> id);

-- Name search: words anywhere in the name, ignoring case (CUS-5).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX customers_name_trgm_idx ON customers USING gin (name gin_trgm_ops);

-- A field is never linked to itself.
ALTER TABLE field_links
  ADD CONSTRAINT field_links_not_self CHECK (field_id <> compatible_field_id);

DO $$
DECLARE
  shop_table text;
BEGIN
  FOREACH shop_table IN ARRAY ARRAY['customers', 'fields', 'field_links', 'forms', 'form_versions']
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

-- Customers and fields are never deleted: fields are hidden, customers merged.
GRANT SELECT, INSERT, UPDATE ON customers, fields, forms TO tailor_app;
GRANT SELECT, INSERT, DELETE ON field_links TO tailor_app;
-- Published versions can only be added and read (FRM-10).
GRANT SELECT, INSERT ON form_versions TO tailor_app;
