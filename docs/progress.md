# Progress

## Step 1: foundation, access and settings (15 Dec 2026)

### Built

- Monorepo (pnpm workspaces): `apps/api`, `apps/worker`, `apps/web`,
  `packages/contract`, `packages/rules`, `packages/ui`, `database`, `tests`.
  The whole stack starts with `docker compose up`.
- `openapi.yaml` is the single contract. Requests and (in tests) responses are
  validated against it. Swagger UI is served at `/api/docs`, and the web app
  uses types generated from the contract. Contract tests check that every route
  in the code is in the contract and the other way round, and that
  `x-permissions` and Idempotency-Key match the code.
- PostgreSQL 17 schema for shops, branches, users, roles, permissions,
  notifications, files, idempotency keys, audit log and platform audit log.
  Every shop table has forced row security keyed on `app.shop_id`.
- Sign-in built into the API with `oidc-provider` (authorization code + PKCE):
  shop code, username and password, lockout, forced password change and
  optional two-step sign-in.
- Users, roles, direct permissions and branch limits. Platform Admin screen to
  create, block and activate shops and reset a shop's Super Admin password.
- Shop settings, branch settings, logo upload to S3-compatible storage.
- Web shell with a permission-filtered menu, branch picker, sign-in, account,
  users, roles, shop settings, branches, audit log and platform shops, in
  English and Urdu (right to left).
- Sample data: shops DEMO1 (two branches) and DEMO2 (Urdu by default), one
  user per starter role, plus a Platform Admin. Passwords are random.
- Offline sync prototype in `prototypes/offline-sync`.

### Requirements covered

ACC-1 to ACC-12, SHP-1 to SHP-6, SEC-1 (shop separation, API and database),
SEC-3 (audit log of access changes).

### Tests (all passing at the end of step 1)

| Suite                                       | Tests |
| ------------------------------------------- | ----- |
| `packages/rules` (written first)            | 26    |
| `packages/contract`                         | 4     |
| `apps/api` (API + database, real app)       | 59    |
| `apps/web`                                  | 3     |
| `packages/ui` translation and colour checks | pass  |
| `prototypes/offline-sync`                   | 8     |
| `tests` browser (Playwright)                | 2     |

The three "done when" checks:

1. Custom role, one branch: `tests/e2e/done-when.spec.ts` (browser) and
   `apps/api/test/access.test.ts`.
2. Shop separation: `apps/api/test/shop-separation.test.ts`, through the API and
   directly in PostgreSQL as the application role.
3. Urdu: `tests/e2e/done-when.spec.ts` checks text, `dir="rtl"` and that the
   menu moves to the right edge.

### Choices made

Stack and tools

- TypeScript 6.0, not 7. TypeScript 7 has no compiler API yet, which the Nest
  CLI and typescript-eslint need.
- Node 26. `.env` files are read with Node's own `process.loadEnvFile`, so no
  config library.
- Prisma 7 with the `pg` driver adapter. Row security is added by hand at the
  end of the migration SQL.
- Three database roles: `tailor_owner` (migrations), `tailor_app` (shop data,
  row security applies), `tailor_platform` (shops and platform tables only).
  Sign-in looks up a shop code through one `SECURITY DEFINER` function.
- `express-openapi-validator` validates requests against `openapi.yaml`.
  Validation runs before the permission check, so a malformed request gets 400
  even without permission. No data is read before the check.
- `openapi-fetch` is used by the web app with the generated types. It is small
  and made by the same project as `openapi-typescript`.
- Local storage is SeaweedFS (S3 compatible).
- Fonts are bundled with `@fontsource` packages, so no outside font service.
- `eslint-plugin-react-hooks` added for lint (React's own plugin).
- Errors follow RFC 9457 with `type: urn:tailor:error:<code>` and a stable
  `code` field. Every answer carries a request ID.

Sign-in

- Access tokens are opaque and short (15 min) and kept only in memory by the
  web app. The refresh token lives only in an HttpOnly, SameSite=Strict cookie
  (`tailor_rt`), is rotated on every use and lasts 12 h.
- A password reset, blocking a user or blocking a shop ends that account's
  sessions at once (`sessions_valid_after`).
- A blocked shop's users get 403 `SHOP_BLOCKED`, both at sign-in and on calls
  with a token issued before the block.
- Sign-in has a per-address limit (`SIGN_IN_RATE_LIMIT`, default 20 per
  minute) on top of the per-account lockout. The limit is counted in memory,
  so with several API copies it must move to Redis.
- Platform Admins do not have two-step sign-in in step 1.

Access

- `orders.discount` was dropped: a discount on a draft is part of
  `orders.create`, and changing it after submit needs `orders.edit.charges`.
- Only users with "all branches" see every branch. A user who holds
  `branches.manage` manages only their own branches, and is given any branch
  they create (Kazim, 15 Dec 2026).
- Starter roles follow the Proposal table, confirmed by Kazim on 15 Dec 2026.
  Counter, tailor and delivery staff get no reports, dashboard or audit log
  until an admin grants them; a rules test keeps it that way.
- Creating a shop takes no Idempotency-Key: the shop code is unique, so a
  repeat gets 409. If creating the first Super Admin fails, the new shop is
  deleted again.

Other

- EXIF stripping of uploaded images is left for step 3 (customer photos). Only
  the logo can be uploaded now; the type is checked from the file content.
- Urdu text was written for this step and needs a review by a native speaker
  (confirmed by Kazim; still open).

### Not finished or known issues

- Urdu text needs a native review.
- The sign-in rate limit is per API copy (in memory).
- Two tabs that refresh at the same moment can sign one tab out, because the
  refresh token rotates. Rare; to handle with a cross-tab lock in a later step.
- `oidc-provider` logs a harmless "already parsed request body" warning on
  token refresh.
- Prisma's `pg` adapter prints a `pg` deprecation warning about overlapping
  queries inside a transaction. It comes from Prisma, not from this code.
- The worker runs only a test job; real jobs arrive with later steps.

### Open before later steps

- C1/C2: order status machine and the meaning of "confirmed" (step 4).
- C5: partial delivery against the balance rule, and I3: receipt numbering
  (step 3).

## Step 2: customers and form builder (15 Dec 2026)

### Built

- Customers: register, edit, search, merge. Several people may share one phone
  number. The CNIC is optional, unique in the shop, encrypted (AES-256-GCM)
  with a keyed hash beside it for search, and masked unless the user holds
  `customers.view_cnic`. A parent or guardian can be linked. Shops can add their
  own customer text fields in Shop settings.
- Field library with eight field types, English and optional Urdu labels,
  body or finished-garment basis, usual limits, choices, links between
  compatible fields, and hiding.
- Forms: create, copy, rename, switch off, edit a draft layout (groups, order,
  required) and publish it as a new, unchangeable version.
- Form builder screen with a live preview in English or Urdu that checks the
  values with the same rules the order screen will use.
- Seven starter forms (draft, see below) copied into every new shop and the
  sample shops, published as version 1.

### Requirements covered

CUS-1 to CUS-5 and CUS-8; FRM-1 to FRM-11 for building, publishing and filling
in forms. Partly: CUS-5 receipt number and QR search, CUS-6 history and CUS-7
branch-limited history need orders (steps 3 and 4). FRM-9 links are stored and
edited; copying values between garments arrives with copying orders (ORD-8,
ORD-9). FRM-3 image fields are defined; the photo is taken on the order screen.

### Tests (all passing at the end of step 2)

| Suite                                       | Tests |
| ------------------------------------------- | ----- |
| `packages/rules` (written first)            | 79    |
| `packages/contract`                         | 4     |
| `apps/api` (API + database, real app)       | 81    |
| `apps/web`                                  | 3     |
| `packages/ui` translation and colour checks | pass  |
| `prototypes/offline-sync`                   | 8     |
| `tests` browser (Playwright)                | 4     |

Done when "a new form is published and filled in": `tests/e2e/step2.spec.ts`
builds a field and a form on screen, publishes it, fills it in through the
preview (required field, quarter inches, 40¼ saved as 40.25) and shows it in
Urdu. `apps/api/test/forms.test.ts` checks the same through the API.

### Choices made

- Measurement units are named `inch` and `cm`, matching the shop setting.
  Inches are kept in quarter steps, centimetres to one decimal place, and both
  are worked out in whole quarters or tenths, so 40¼ and 40.25 always save as
  `"40.25"`. Limits only warn (FRM-7).
- Phone numbers are saved as `+<country code><number>`. Numbers typed without
  a code get Pakistan's (+92). Search matches the start of the number, so a
  phone matches with or without the code. No phone library was added.
- A 13-digit CNIC is saved as 12345-1234567-1; other national IDs as capital
  letters and digits. Masking shows the last four characters.
- Name search matches every typed word anywhere in the name, ignoring case,
  using a trigram index (`pg_trgm`).
- Merging: the duplicate keeps a pointer to the remaining record and leaves
  search. The remaining record takes the duplicate's CNIC if it has none.
  Guardians pointing at the duplicate move. Orders will move once they exist.
- Customers and fields are never deleted; the database gives the application
  no DELETE right on them. Published form versions can only be added and read.
- Each starter garment has its own fields (`shirt_chest`, `pants_waist`, ...),
  because the same word can mean a different measurement on another garment.
  Fields that mean the same thing (shoulder, sleeve, chest, waist, hip, neck,
  cuff, daman, and shalwar/pajama length and bottom) are linked. Lengths are
  not linked.
- Copying values to another garment uses field links only, as the TSD says,
  even when two forms share a field.
- A version holds a full copy of every field, so later changes to the library
  never change old orders (FRM-10).
- The order line's instructions box (BRD: "Every form also has an
  instructions text box") belongs to the order, not the form. The preview
  shows it so staff see the full layout.
- `GET /customers/{id}/history` from the TSD is not built yet: it returns
  orders, which arrive in step 3. The customer page says so.
- Shop-defined customer fields are text only.

### Starter forms: draft

The starter fields, usual limits, body or finished marks, choices and Urdu
labels in `database/src/starter-forms.ts` are a first draft and must be checked
by a working tailor before the pilot. They are plain data and easy to change;
every shop can also change its own copy on screen.

### Open before step 3

- C5: partial delivery against the balance rule.
- I3: receipt number format.

## Offline sync prototype (Release 2 preparation)

Shows that devices working offline with UUID v7 IDs, an outbox and
idempotency keys lose nothing and create no duplicates on a network that drops
requests and answers. Also shows that a pull cursor based only on sequence
skips rows when transactions commit out of order, and that holding the cursor
below the oldest open write fixes it (review item I13). In PostgreSQL this
maps to `pg_snapshot_xmin(pg_current_snapshot())`.
