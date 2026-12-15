# Offline sync prototype

A learning prototype for the Release 2 offline app. It is **not** part of the
product and nothing imports it.

It checks two ideas before Release 2 depends on them:

1. **Nothing lost, nothing repeated.** Devices create records offline with
   their own UUID v7 IDs and keep each change in an outbox with an
   idempotency key. On a connection that drops requests and answers, they
   resend until confirmed. The server stores each key's answer, so a resend
   never makes a copy.
2. **A safe pull cursor.** Pulling "everything after the last sequence seen"
   loses rows when a slow transaction commits after a faster, later one. The
   server only returns rows below the oldest open write (a watermark). In
   PostgreSQL this maps to `pg_snapshot_xmin(pg_current_snapshot())`.

Run: `pnpm --filter @tailor/offline-sync-prototype test`
