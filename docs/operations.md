# Running and operating the system

Use the [shop installation guide](shop-install.md) for a clean shop.

## Run the development demo with Docker

Needs Git, Docker with Compose, and Node 26 (only for the first command).

```sh
git clone https://github.com/musanikazim/tailor.git
cd tailor
node deploy/init-env.mjs        # once: writes .env with random secrets
docker compose up -d --build    # database, cache, storage, migrations, api, worker, web
docker compose ps               # wait until api shows "healthy"
```

Open http://localhost:8080. Sample shops and their sign-in details are in
`sample-credentials.txt`, written on first start.

Sign-in starts from http://localhost:8080 for every user. Shop staff enter
their shop code; the Platform Admin ticks "I am a Fintizan Platform Admin"
and leaves the shop code empty, then lands on `/platform/shops`. There is no
`/admin` page.

If the browser jumps to an address this app does not have (for example
`/api/v1/auth/iam/start`), another app that used port 8080 earlier left a
cached redirect or service worker. Clear the site data for `localhost:8080`
(DevTools, Application, Clear site data) or use a private window.

Useful commands:

```sh
docker compose logs -f api worker      # follow the logs
git pull && docker compose up -d --build   # update to the latest code
docker compose down                    # stop (data is kept)
docker compose down -v                 # stop and delete all data
```

### On Windows

Works with Docker Desktop (WSL 2 backend) from PowerShell. The repository's
`.gitattributes` keeps every text file at LF line endings, whatever Git's
`core.autocrlf` setting is, because the database and storage start-up files
run inside Linux containers and a CRLF ending breaks a shell script there
(`/bin/sh^M: bad interpreter`, exit code 126). The database set-up is plain
SQL and the storage script is cleaned of CRLF on start, so even a copy with
CRLF endings now starts.

If a start failed before, the database volume was created but its roles were
not, and PostgreSQL skips the set-up on every later start. Clear it once:

```powershell
git pull
docker compose down -v          # deletes the half-made database (no real data yet)
docker compose up -d --build
```

A copy cloned before `.gitattributes` existed keeps its CRLF files until they
are checked out again. To refresh them (this discards local changes to
tracked files):

```powershell
git rm -r --cached -q .
git reset --hard
```

Ports 5432, 6379, 8333 and 8080 must be free. A PostgreSQL installed directly
on Windows usually holds 5432; stop its service or change the port in
`compose.yaml`.

Per-installation technical settings go in `.env.custom`, which overrides
`.env`. Message providers can stay switched off: every order function works
without them.

## Production layout (TSD "Deployment and operations")

- `web` 2 copies, `api` 2 copies, `worker` 1 or more.
- PostgreSQL, Redis and file storage are managed cloud services.
- HTTPS ends at the cloud load balancer, which forwards to `web`. The API
  trusts one proxy hop for the client address and secure cookies.
- Set `NODE_ENV=production` and take secrets from the cloud's secret store.
  The seed refuses to run in production, so no sample data is loaded.

## Backups

| What     | How                                                                                                                                          | Kept    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Database | Managed PostgreSQL with daily full backup and point-in-time recovery (continuous log archiving), so at most a few minutes of data is at risk | 30 days |
| Files    | Storage bucket with versioning on, and a daily copy to a bucket in another region                                                            | 30 days |
| Settings | `.env.custom` and the secret store entries, kept by the operator                                                                             | always  |

The database encryption key (`ENCRYPTION_KEY`) must be backed up separately
from the database. Without it CNIC numbers and provider credentials cannot be
read after a restore.

For a single-server install without managed services, a daily dump is enough
to start with:

```sh
docker compose exec -T postgres pg_dump -U postgres -Fc tailor > tailor-$(date +%F).dump
```

## Restore test (every quarter, target 4 hours)

1. Restore the database to a new instance at a chosen time.
2. Point a staging copy of `api` and `worker` at it, with the same
   `ENCRYPTION_KEY`.
3. Sign in, open a recent order, print its receipt and open a fabric photo.
4. Write down the time taken and any problem in the operations log.

From a dump on a single server:

```sh
docker compose exec -T postgres pg_restore -U postgres -d tailor --clean --if-exists < tailor-2026-12-15.dump
```

## Monitoring

Each container answers `/health/live` and `/health/ready`. Alerts to set up
on the cloud: API errors, slow responses, waiting jobs in the queue, failed
backups and low disk space. Every request carries one `requestId` from the
screen to the logs and the audit entry.
