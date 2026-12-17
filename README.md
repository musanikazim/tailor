# Tailor Shop Management System

[Windows setup and network sharing](docs/windows.md)

[Read the illustrated business guide](docs/guide/README.md) · [Printable PDF](docs/Fintizan-Shop-Guide.pdf) · [اردو رہنما (PDF)](docs/Fintizan-Shop-Guide-Urdu.pdf)

Fintizan Tailor Shop Management System, Release 1. Built from the Release 1
Proposal, BRD and TSD. Progress and every design choice are in
[docs/progress.md](docs/progress.md).

The earlier browser-only demo (built from BRD v1.1) remains in git history at
commit `e85a7ac`.

## Layout

| Folder                    | What it is                                                       |
| ------------------------- | ---------------------------------------------------------------- |
| `apps/api`                | NestJS API, sign-in (`/oidc`) and Swagger UI (`/api/docs`)       |
| `apps/worker`             | Background jobs (BullMQ)                                         |
| `apps/web`                | React web app, English and Urdu                                  |
| `packages/contract`       | `openapi.yaml`, the single API contract, and its generated types |
| `packages/rules`          | Business rules shared by API and web (permissions, lockout, ...) |
| `packages/ui`             | Theme, components and translations                               |
| `database`                | Prisma schema, migrations (with row security) and sample data    |
| `tests`                   | Browser tests (Playwright)                                       |
| `prototypes/offline-sync` | Release 2 learning prototype, not part of the product            |
| `deploy`                  | Dockerfile, Nginx, PostgreSQL and storage setup                  |

## Shop installation

Use the [shop guide](docs/shop-install.md) for a clean installation with
private credentials, persistent storage and backup jobs. The commands below
are for a development instance with sample data.

## Run the demo

Needs Docker with Compose, and Node.js 26 for the one-time setup.

```sh
node deploy/init-env.mjs   # creates .env with random secrets (once)
docker compose up -d --build
```

Open <http://localhost:8080>. Swagger UI is at <http://localhost:8080/api/docs>.

With `SEED_SAMPLE_DATA=true` (the default in `.env.example`) the first start
creates two sample shops and writes their random passwords to
`sample-credentials.txt` in this folder. That file is git-ignored. On Linux it
is owned by root: read it with `sudo cat sample-credentials.txt`.

Settings: technical settings live in `.env`. Put per-installation changes in
`.env.custom`, which overrides `.env`. Business settings live in the database
and are changed on screen.

For updates, backups, restore and production setup see
[docs/operations.md](docs/operations.md).

## Develop

```sh
pnpm install
docker compose up -d postgres redis storage
pnpm db:migrate && pnpm db:seed
pnpm dev:api        # http://localhost:3000
pnpm dev:web        # http://localhost:8080
```

## Check

```sh
pnpm lint
pnpm typecheck
pnpm test           # unit, contract, API and database tests (needs postgres and redis running)
pnpm test:e2e       # browser tests against the running stack on :8080
```

`pnpm test:e2e` uses Playwright's own browser. To use an installed Chromium
instead, set `CHROMIUM_PATH`.

After changing `packages/contract/openapi.yaml`, run `pnpm contract:types`.
The contract tests fail if the code and the contract disagree.
