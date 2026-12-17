# Release 1 single-computer shop installation

Use a fresh checkout, Git, Node.js 26 and current Docker Compose v2 with
Linux containers. Allow Internet access for the first build. Use an encrypted
disk. This profile runs on the counter computer and publishes only the local
web port. Use sample customer details until the [release checks](release-1-audit.md)
and [shop scenarios](acceptance-tests.md) are signed off.

## First install

Run these commands in an interactive terminal. Do not run the development
Compose file against a shop. Use a separate Docker host or context per
independent installation. The default project name is `fintizan-shop`.

```sh
git clone --single-branch --branch release-1/step-7-qa https://github.com/musanikazim/tailor.git fintizan-shop
cd fintizan-shop
node deploy/init-env.mjs --shop
```

Keep an encrypted copy of `.env.shop` off the computer. It contains the
database, storage, signing and encryption secrets. Losing the encryption key
can make customer information unrecoverable. Never send this file or the
output of Compose configuration commands to support.

Before starting, optionally set `SHOP_BACKUPS` in that file to an absolute
path on an encrypted mounted drive accessible to Docker. The default is
`./backups`. Verify the drive is mounted before every start. If port 8080 is
busy change both `SHOP_PORT` and the port in `SHOP_URL`.

```sh
docker compose --env-file .env.shop -f compose.shop.yaml up -d --build --wait --wait-timeout 240
docker compose --env-file .env.shop -f compose.shop.yaml ps -a
docker compose --env-file .env.shop -f compose.shop.yaml run --rm --no-deps migrate node dist/bootstrap.js
```

Expect eight healthy services and a migration job that exited with code 0.
The last command works once on an empty installation. Save the temporary
password privately. If the stack fails to start, check Docker disk space and
the failed service logs. Keep the volumes and keys intact.

1. Open <http://localhost:8080> on the same computer. Tick the Platform Admin
   option, leave the shop code blank and sign in as `platform`. Change the
   password immediately and store it in a password manager.
2. Open Shops, choose New shop, enter the shop code and Super Admin details,
   and save the temporary password before closing the dialog.
3. Sign out. Sign in as that administrator with the shop code and change the
   password. Set the branch address, receipt series, languages and footer.
   Have a working tailor check the editable starter forms.
4. Create separate staff accounts with only their required branch permissions.
   Use a test order to verify both A5 receipts, the balance and the tailor's
   restricted view. SMS and WhatsApp use a test provider.
5. Before adding other devices, configure a trusted HTTPS reverse proxy on
   this host, set `SHOP_URL` to its exact HTTPS origin and adjust
   `TRUST_PROXY_HOPS` for the actual chain including Nginx. Replace forwarded
   headers at the edge and verify sign-in and QR links from a shop device.
   Never expose the data services or the local HTTP port to the Internet.

## Backups and recovery

Each job runs on startup and sleeps five minutes after each successful run.
Database dumps rotate after roughly 90 minutes and one daily copy is kept
for about 30 days. Files are copied under `files/objects` without propagating
deletions. Review disk space and retention, including customer privacy
obligations. Monitor both backup services and their `last-success` timestamps.
A stopped or unhealthy service needs immediate attention. Full dumps take
longer as data grows. Local snapshots alone cannot guarantee a 15-minute
recovery point or protect against loss of the computer. Configure encrypted,
versioned off-site storage and continuous PostgreSQL log archiving for the
production recovery target.

For a recovery exercise use a **separate, empty Docker host** with the same
code revision, original `.env.shop` and a copy of the backups. Keep outbound
integrations isolated. Use a new empty backup directory for the restored
installation. Select a completed dump and an object snapshot taken at or
after that dump. Run the following in Bash, replacing the example paths.

```sh
set -eo pipefail
shop() { docker compose --env-file .env.shop -f compose.shop.yaml "$@"; }
shop up -d --wait postgres redis storage
shop exec -T postgres pg_restore --exit-on-error -U postgres -d tailor < /recovery/database/selected.dump
shop run --rm --no-deps -v /recovery/files/objects:/restore:ro --entrypoint sh files-backup -ec 'rclone copy /restore "shop:$STORAGE_BUCKET" --immutable && rclone check /restore "shop:$STORAGE_BUCKET" --download'
shop up -d --build --wait --wait-timeout 240
```

Skip bootstrap on restore. Check sign-in, decrypted records, last receipt,
payments, uploaded photos and both PDFs. Reconcile any missing activity and
record elapsed time and the newest recovered transaction. Keep the original
installation isolated until the restored copy has been accepted.

## Updates

Close the counter, confirm current backups and record the installed revision
with `git rev-parse HEAD`. Keep the same directory, environment file and
project name. Never use `down -v` or delete Docker volumes.

```sh
docker compose --env-file .env.shop -f compose.shop.yaml stop
git pull --ff-only origin release-1/step-7-qa
docker compose --env-file .env.shop -f compose.shop.yaml up -d --build --wait --wait-timeout 240
```

Check sign-in and the last order before reopening. If a migration fails,
keep writes paused, inspect the migration logs and recover the previous
revision with its matching backup on a separate host if needed.
