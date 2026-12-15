/**
 * Prisma command-line settings.
 *
 * Migrations run as the database owner role (MIGRATION_DATABASE_URL). The API
 * never uses that role: it connects as the restricted application role, which
 * is subject to row-level security.
 */
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Same order as the apps: .env.custom overrides .env, and real environment
// variables override both.
for (const file of ['../.env.custom', '../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL ?? '',
  },
});
