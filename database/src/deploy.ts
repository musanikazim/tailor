/**
 * Execute the checked-in PostgreSQL migrations without network downloads on
 * the shop computer. Keep the standard migration ledger for future upgrades.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error('Missing MIGRATION_DATABASE_URL');
const root = join(import.meta.dirname, '../prisma/migrations');
const files = readdirSync(root, { withFileTypes: true })
  .filter((f) => f.isDirectory())
  .map((f) => f.name)
  .sort();
if (!files.length) throw new Error('Missing database migrations');
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  await db.query('SELECT pg_advisory_lock(72707369)');
  await db.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL,
    finished_at timestamptz, migration_name varchar(255) NOT NULL,
    logs text, rolled_back_at timestamptz, started_at timestamptz NOT NULL DEFAULT now(),
    applied_steps_count integer NOT NULL DEFAULT 0
  )`);
  const { rows } = await db.query<{
    migration_name: string;
    checksum: string;
    finished_at: Date | null;
  }>(
    'SELECT migration_name,checksum,finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY migration_name',
  );
  if (rows.length > files.length) throw new Error('Database is newer than this application');
  for (const [index, name] of files.entries()) {
    const source = readFileSync(join(root, name, 'migration.sql'), 'utf8');
    const checksum = createHash('sha256').update(source).digest('hex');
    const recorded = rows[index];
    if (recorded) {
      if (
        !recorded.finished_at ||
        recorded.migration_name !== name ||
        recorded.checksum !== checksum
      )
        throw new Error('Check migration history before upgrading: ' + name);
      continue;
    }
    // Some migrations include a transaction wrapper. Use one outer transaction
    // for both their statements and the ledger entry.
    const sql = source.replace(/^(?:\s*--[^\n]*\n)*\s*BEGIN;([\s\S]*)COMMIT;\s*$/i, '$1');
    if (/^\s*(BEGIN|COMMIT|ROLLBACK);/im.test(sql))
      throw new Error('Unexpected transaction control in ' + name);
    await db.query('BEGIN');
    try {
      await db.query(sql);
      await db.query(
        'INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES ($1,$2,$3,clock_timestamp(),1)',
        [randomUUID(), checksum, name],
      );
      await db.query('COMMIT');
      console.log('Applied', name);
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }
} finally {
  await db.end();
}
