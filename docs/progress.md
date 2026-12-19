# Progress

## Windows candidate 2eafb62 · 19 December 2026

[Download the verified Windows ZIP](https://github.com/musanikazim/tailor/releases/download/windows-2eafb62/Fintizan-Tailor-Windows-2eafb62.zip)
or open the [release and checksum](https://github.com/musanikazim/tailor/releases/tag/windows-2eafb62).
The [main checks](https://github.com/musanikazim/tailor/actions/runs/50492717744)
passed with the matching Playwright headless browser for A5 checks.
[Publication](https://github.com/musanikazim/tailor/actions/runs/50493149856)
verified the installer revision and file checksums. The downloaded archive
passed independent SHA-256 verification, including each of its four files.

Application revision `2eafb62` is shared by Windows, Docker and hosted
deployments. Use the updated application and database migrations together.
Guide revision `25f18fe` contains the [English](Fintizan-Shop-Guide.pdf)
and [Urdu](Fintizan-Shop-Guide-Urdu.pdf) shop guides, each with 63 illustrated
steps on 67 pages, plus [first sign-in instructions](First-sign-in.txt).
Open **Start → Fintizan first sign-in** for the unique initial credentials.
For an existing shop, back up with **Manage shop server → 2**, keep a
separate copy, run setup in the same folder and use the existing login.

- Changes include separate delivery and payment states, credit and discounts,
  per-garment prices, repeat orders, updated diagrams, tailor history, reserved
  work, fabric photos, personal slips and monthly wage statements.
- Local build, type checks, formatting, lint and production dependency audit
  passed. All 425 main suite tests passed, including 188 API and eight
  offline prototype tests. Both Windows gateway checks passed. The interface
  checks covered 987 entries in each language and the shop palette.
- PRF-1, PRF-2 and NUM-2 passed on the isolated shop with 100,000 customers.
  The slowest of 32 searches took 253 ms. Fifty concurrent submissions took
  at most 1,134 ms each and issued L/0001 through L/0050 without gaps.
- All 25 browser scenarios passed together, covering phone, tablet and
  desktop layouts, shared queues, trial, alteration, delivery, multilingual
  receipts, staff wages, repeat orders and external API access.
- [Windows Server verification](https://github.com/musanikazim/tailor/actions/runs/50491871425)
  passed all five locations, including drive root, second drive and ReFS.
  Automated checks cover registration, service startup, backup and restore.
- Windows displays Fintizan in Installed apps. The installer is unsigned.
  Physical devices, live Tailscale access, camera use, paper output and shop
  acceptance remain unverified. Messaging uses test providers.

## Earlier checkpoint · 18 December 2026

### Implemented and pushed

- NUM-1, NUM-4, ORD-1, ORD-8. Year suffixes allow continuous numbering.
  New orders use the active branch and allow refreshing missing access.
- WRK-1, WRK-2, WRK-4, ACC-8. Assignment is optional. Counter staff with
  order submission, viewing and status permissions can route an unassigned
  stitching piece to an active branch tailor. Tailors can claim from Unassigned.
  Reassignment stays restricted. The name recorded under Stitched by is
  separate from the queue. Visible work lists refresh every five seconds.
- PAY-1 to PAY-5. Cash above the balance shows change before confirmation.
  Only the applied amount goes into the ledger. Noncash overpayment stays
  blocked. Customer cash tendered and change are not stored separately.
- REP-1 to REP-7, ACC-9, ACC-10, SEC-3. New daily and month-to-date net
  collections use shop time. The owner has reports by default. Shop admins
  can explicitly enable reporting and payment visibility through the
  audited permission flow. Report navigation and audit summaries are bilingual.
- FRM-6, FRM-7, ORD-3. Measurement diagrams and optional local photo overlays
  support five silhouettes. The overlay is a manually positioned illustration.
  It cannot predict fit. Customer preview photos are temporary. Fabric attached
  to a piece still uses the authenticated file API. Custom fields may appear
  only in the measurements list.

### Verification at this checkpoint

- Build, lint and type checking completed. 413 automated checks passed
  (195 rules, 178 API, 14 receipt, 11 worker, 8 offline prototype, 4 contract,
  3 web). Two Windows gateway tests passed separately.
- 16 Chromium scenarios passed with local API, worker and web running.
  Coverage includes simultaneous claim protection at API level, open queue
  updates, optional counter assignment, change at handover, diagram and photo
  controls, audit display, collection links and 15 pages at three widths in
  English and Urdu. Earlier failed browser checks were corrected and rerun.
- [Windows build and installation checks](https://github.com/musanikazim/tailor/actions/runs/50200880701)
  passed on all five Windows Server configurations (default, custom,
  second drive, drive root and ReFS). The local unsigned installer uses
  the same source revision but is a separate build. The payload archive
  passed integrity checks and comparisons against 80 API, 48 web and 9
  worker files. The distribution ZIP and checksums passed verification.
- Both application guides contain 58 pages and 54 illustrated steps.
  Layout checks found no page overlaps. The PDFs exclude installation
  infrastructure instructions. The temporary password is unique per
  installation. Open Start → Fintizan → Manage shop server → 7 to view
  it privately. Back up with option 2 before upgrading an existing shop.
- Reproduce with `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
  `node --test tests/windows-gateway.test.mjs` and `pnpm test:e2e`
  against a seeded test stack. Build Windows through the Windows workflow.

### Outstanding before unconditional client rollout

Interactive Windows desktop installation and real-device camera checks are
unverified. Code signing is outstanding. Live messaging accounts have not been
provided. Keep test providers enabled. Physical print review and shop pilot
are deferred by request. No claim of final client acceptance has been made.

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

## Step 3: orders, numbering, payments and receipts (15 Dec 2026)

### Built

- Receipt number format per branch on the Branches screen: prefix, separator,
  digits, start number, suffix and yearly restart, with a live example.
- New order screen: find or register the customer (everyone on a shared phone
  is listed by name), add garments from the published forms, quantity, charge
  per piece, measurements and choices, instructions, trial and delivery dates,
  discount and advance. Totals are previewed with the shared rules. Enter moves
  to the next measurement. Save draft or Submit.
- Drafts: no receipt number, may be incomplete, can be changed or erased.
- Submit, in one transaction: required fields and dates, pieces (quantity 3
  gives 1 of 3, 2 of 3, 3 of 3), the receipt number, totals, the advance as the
  first payment, revision 1 as a full copy, audit entry and `order.submitted`
  event. If anything fails nothing is saved and no number is used.
- Orders list with search by receipt number (separator, zeros and letter case
  ignored), customer name or phone. No amounts in the list.
- Order details: garments, values and pieces; totals; payment history; take a
  payment, refund, reverse; delete a mistaken order.
- Customer receipt and tailor slip on A5, printed from the browser, with a QR
  code that holds only the order's address. A reprint is marked COPY and
  logged. The worker makes the same receipts as A5 PDFs with headless Chromium
  and the bundled Noto fonts, stored per receipt type, revision and language.

### Requirements covered

ORD-1 to ORD-6; NUM-1 to NUM-7; PAY-1 to PAY-7; RCP-1 to RCP-6; DEL-1 and
DEL-2. Acceptance tests 1, 2, 7 and 10 pass through the API, and 1 and 2 also
through the screens.

Partly or not yet:

- ORD-3 fabric photos: the piece has the column; upload with location data
  removal comes with the work list (step 4).
- ORD-7 editing a submitted order with a reason and a new revision, and
  ORD-8 to ORD-10 copying orders: step 4, with revisions and customer history.
- PAY-8 delivery with a balance: the rule is written and tested in
  `packages/rules` (`checkHandOver`); the delivery screen is step 4.
- CUS-5 search by receipt number works on the orders list; the QR scan screen
  and CUS-6 history come with step 4.
- Assigning a default tailor on submit: pieces start as Assigned with nobody
  assigned. Who gets them is part of the work list (step 4, review item C1).

### Tests (all passing at the end of step 3)

| Suite                                       | Tests |
| ------------------------------------------- | ----- |
| `packages/rules` (written first)            | 133   |
| `packages/receipts`                         | 11    |
| `packages/contract`                         | 4     |
| `apps/api` (API + database, real app)       | 107   |
| `apps/worker` (PDF, needs Chromium)         | 2     |
| `apps/web`                                  | 3     |
| `packages/ui` translation and colour checks | pass  |
| `prototypes/offline-sync`                   | 8     |
| `tests` browser (Playwright)                | 5     |

Done when "three shirts are ordered and printed on A5":
`tests/e2e/step3.spec.ts` takes the order on screen as counter staff (3 × 1,500,
discount 500, advance 1,000), checks 4,000 total, 3,000 outstanding and three
pieces, prints the customer receipt (amounts, no measurements, COPY on the
second print) and the tailor slip (measurements, no amounts, also in Urdu),
and fetches the worker's PDF, checking it is A5 portrait.
`apps/api/test/orders.test.ts` covers 50 submits at once (50 numbers in
sequence, no repeats), the yearly restart, number clashes, deleted numbers not
reused, payment limits, reversals, branch separation and that no amount field
reaches users without `payments.view` or the tailor slip.

### Choices made

- Decision C5 (shop owner, 15 Dec 2026): the full order balance is due at the
  first pickup, even for one piece. Users with `payments.deliver_with_balance`
  may hand over with a balance and a reason. Coded as `checkHandOver` in the
  rules; used by the delivery screen in step 4.
- Decision I3 (shop owner, 15 Dec 2026):
  - saving a format that could issue a number already used is refused
    (`NUMBER_CLASH`);
  - a yearly restart needs a letter suffix (A, B ... Z, AA) or a year token
    (`{YYYY}` or `{YY}`). Year tokens now also support continuous numbering.
  - prefixes and suffixes are compared ignoring letter case, and an empty
    prefix is a value, so two branches cannot both leave it empty.
- A format change closes a series that has issued numbers and opens a new
  one. Changing only the restart option preserves the current counter.
  A series that issued nothing is changed in place.
- The yearly restart happens on the first submit of the new year in the shop's
  time zone, inside the number lock, and starts again from the series' start
  number. If those numbers were already used (only possible if the database was
  changed by hand), it carries on after the last one instead of failing at the
  counter.
- NUM-2 is met as "no gaps and no repeats": the branch's series row is locked
  for the rest of the submit transaction, so submits wait their turn. Strict
  arrival order cannot be promised by a lock (review item I3).
- A branch has no number format until one is saved. Submit is refused with
  `NO_NUMBER_FORMAT` and the screen points to the Branches page. The sample
  branches have MB, SB and RW with three digits.
- Order status is only `draft` or `submitted` for now. The status worked out
  from the pieces (In progress, Ready, Closed ...) comes with the work list,
  after review items C1 and C2 are decided.
- `GET /orders/{id}` answers `OrderView` (with amounts) to users with
  `payments.view` and `OrderWorkView` (no amount fields at all) to everyone
  else. The work view is built field by field, never by removing amounts.
- The tailor slip response type (`TailorReceipt`) has no amount fields.
  Tests walk every key of the answer to make sure.
- Money is whole paisa in a `bigint` inside the rules, `numeric(12,2)` in the
  database, and text such as `"1500.00"` in the API. No floating point.
- The discount can never be more than the charges, and the advance never more
  than the total; both are refused when the draft is saved.
- Payments, refunds, reversals, revisions and prints can only be added: the
  database gives the application no UPDATE or DELETE right on them. A database
  trigger refuses to erase a submitted order.
- A payment is booked to the order's branch.
- Values of a line are sent and received as one `values` object; the database
  keeps measurement fields and the rest in separate columns, as the TSD data
  model says.
- Receipts: one template package (`packages/receipts`) is used by the browser
  print page and the worker, so paper and PDF match. Everything sits in a table
  whose header repeats on every printed page, so the receipt number is on each
  page (RCP-4). No filled areas in shop colours; text is the darkest theme
  brown. Urdu uses Noto Nastaliq Urdu with more line height. Numbers, phones
  and receipt numbers stay left to right.
- Printing is recorded through `POST /orders/{id}/receipts/{kind}/prints`
  before the print dialog opens. The first print is the original; later ones
  are copies and go into the audit log.
- PDFs are made when first asked for (`Accept: application/pdf`); the request
  waits up to 10 seconds, then answers `RECEIPT_NOT_READY`. Making them on
  submit would need the worker to read the outbox, which comes with messages
  in step 5.
- New libraries: `qrcode` (small, draws the QR code, in `packages/receipts`),
  `playwright-core` for the worker's Chromium (Playwright was already approved
  for tests), `bullmq` in the API to send jobs (already used by the worker).
  The worker image installs Alpine's `chromium` package.
- Idempotent replays now answer with the route's own status code (a repeated
  submit answers 200, not 201).

### Not finished or known issues

- The worker's Docker image now installs Chromium from the Alpine package
  mirror. That build step could not run in the build sandbox (the mirror is
  blocked there), so PDFs were checked with the worker running outside Docker
  against the same database, Redis and storage. Build the worker image once on
  a normal network before staging.
- Urdu receipt text (`receipt.*`, `orders.*`, `payments.*`, `numbering.*`)
  needs the same native check as the rest of the Urdu text.
- Print sizes were checked as PDFs (A5 portrait, long orders continue on a
  second page). A check on a real A5 printer is still needed (TSD print tests,
  step 7).

### Open before step 4

- C1: missing status moves (back from Ready or Finalized to alteration, undo
  last step, trial flag on the alteration, position of added stages, unassigned
  queue).
- C2: the order status list and how each is worked out from the pieces.

## Step 4: work list, stages, alterations, cancellation and delivery (15 Dec 2026)

### Built

- Stages: Stitching, Trial, Finishing and Delivery are built in. The owner can
  rename them, switch Trial off, set a default person or role per stage, and
  add stages before or after Stitching (Settings, Stages).
- My work: three queues, Mine, Unassigned (pieces waiting in a stage of one of
  my roles) and All (for users who may see every order). Search, late pieces
  first, then by due date. No amounts anywhere on this screen.
- Piece moves on the work card and the order page: start, move to the next
  stage, finalize, ready, hold and resume, alteration, cancel, and undo last
  step. "Stitched by" is filled from the login, can be any name, and earlier
  names are suggested.
- Reassign a piece; the new person sees it at once, the old one does not.
- Alterations: request text, changed measurements, due date, optional trial
  date and optional charge. The original values stay on the order; each
  alteration is listed separately and the tailor slip prints the piece again
  with the changed values marked.
- Cancel one piece or the whole order, with reason and "fabric returned".
- Delivery screen and hand-over card on the order page: tick ready pieces,
  take the balance, hand over.
- Edit a submitted order (ORD-7): reason required, a new revision with a full
  copy, change history (revisions and piece log) on the order page.

### Requirements covered

WRK-1, WRK-2, WRK-4 to WRK-8; CAN-1 and CAN-3; ORD-7; PAY-8. Acceptance test
"an altered order is delivered and closed" passes through the screens.

Partly or not yet:

- WRK-3: the QR on the slip opens the order page, where staff can move the
  piece and the log shows who moved it and who stitched it. A separate scan
  screen inside the app is not built.
- CAN-2: the answer is stored on every cancellation; the cancellation report
  comes with reports.
- ORD-7, CAN-1 "tailor is alerted": the events are written to the outbox
  (`order.revised`, `piece.cancelled`, `piece.assigned`); sending messages is
  step 5.
- ORD-3 fabric photos, ORD-8 to ORD-10 copying orders, CUS-6 customer history:
  not built yet.

### Tests (all passing at the end of step 4)

| Suite                                       | Tests |
| ------------------------------------------- | ----- |
| `packages/rules` (written first)            | 170   |
| `packages/receipts`                         | 12    |
| `packages/contract`                         | 4     |
| `apps/api` (API + database, real app)       | 127   |
| `apps/worker` (PDF, needs Chromium)         | 2     |
| `apps/web`                                  | 3     |
| `packages/ui` translation and colour checks | pass  |
| `prototypes/offline-sync`                   | 8     |
| `tests` browser (Playwright)                | 6     |

Done when "an altered order is delivered and closed":
`tests/e2e/step4.spec.ts` uses three logins at once. The tailor starts the
piece from the Unassigned queue, the counter finalizes and marks it ready,
takes the balance and hands it over (order Closed). The owner then adds an
alteration with a 300 charge: the order reopens with 300 outstanding, the
tailor sees the changed values marked, the piece goes round again and is
delivered, and the order closes.

### Choices made

- Decision C1 (shop owner, 15 Dec 2026): Ready and Finalized can go back to
  Alteration required; "undo last step" needs its own permission
  (`work.undo`, new, sensitive, owner only at start) and a reason; the trial
  date is stored on the alteration; added stages sit before or after
  Stitching; pieces with nobody assigned wait in an Unassigned queue per stage
  role.
- Decision C2 (shop owner, 15 Dec 2026): order status is worked out from the
  pieces: Draft, In progress, Ready, Partly delivered, Closed, Cancelled.
  Deleted stays a separate flag; "submitted" orders became In progress.
- All pieces handed over but a balance still owed (only possible with
  `payments.deliver_with_balance`) stays Partly delivered, not Closed.
- Undo only reverses a forward step (advance, finalize, ready) and only while
  the piece has not moved again. Holds, alterations and cancels are not undone.
- Hold and resume use `work.assign`, as they change who works on the piece.
- When a piece enters a stage with a default person, it is assigned to them.
  An unassigned piece is claimed by the first user with the stage's role who
  moves it.
- An alteration with a charge needs `payments.view` as well as `work.alter`.
- The All queue is open to `work.view_all` and to `orders.view`, since order
  users can already open every order.
- Form versions can be read by work and order users, so slips and work cards
  can show labels.
- An edit after submit refuses value or charge changes on a line that has a
  piece handed over, and a quantity can only go up (new pieces are added;
  remove one by cancelling it).
- Hand-over takes the payment first through the payments endpoint, then
  checks the C5 rule (`checkHandOver`). With a balance, a reason is required
  and the audit log gets `order.delivered_with_balance`.
- Cancel suggests keeping nothing before work starts; after it starts a kept
  charge must be entered and cannot be more than the piece's charge. Any money
  to give back is then a normal refund.
- Migrations now run inside their own transaction (`BEGIN`/`COMMIT` in the
  file), because Prisma does not wrap them. Enum changes create a new type
  instead of `ADD VALUE`, which cannot be used in the same transaction.

### Not finished or known issues

- The Counter staff starter role has no `work.alter`, so at the counter only
  the owner can record an alteration. Needs the shop owner's decision.
- Urdu text for the new screens (`work.*`, `stages.*`, new `orders.*`) needs
  the native check.
- The worker image's Chromium install is still not checked inside Docker
  (same as step 3).

## Step 5: messages, dashboard and reports (15 Dec 2026)

### Built

- Message settings screen: SMS, WhatsApp and email each switched on or off,
  a provider per channel, the trial reminder hour, and the wording of every
  event per channel in English and Urdu, with a test send before saving.
- Six events: order received, trial reminder, order ready, payment received,
  date changed and order cancelled. Wording the shop never changed comes from
  the built-in text in `packages/rules` (`DEFAULT_TEMPLATES`).
- The worker reads the outbox in order, writes one queued message per
  switched-on channel for customers who agreed, and sends each through the
  channel's connector. Three failed attempts mark it failed. Messages list
  (all messages) and a Messages card on each order page, with Resend.
- Trial reminders: once a day in the shop's chosen hour, for open orders and
  open alterations with a trial today; never sent twice.
- "Share PDF" on the receipt page: the phone's share sheet (WhatsApp, email)
  where the browser supports it, otherwise a download. Works with every
  channel off (MSG-6).
- Dashboard with every BRD figure; each figure opens the report behind it.
- Reports REP-1 to REP-7 with period, branch and garment filters; view,
  print, save as Excel (.xlsx) or PDF (printed by the worker).

### Requirements covered

MSG-1 to MSG-6, REP-1 to REP-7, the dashboard table. Acceptance test "a
ready message arrives and the figures match" passes through the screens.

### Tests (all passing at the end of step 5)

| Suite                                       | Tests |
| ------------------------------------------- | ----- |
| `packages/rules` (written first)            | 179   |
| `packages/receipts`                         | 12    |
| `packages/contract`                         | 4     |
| `apps/api` (API + database, real app)       | 141   |
| `apps/worker` (PDF, needs Chromium)         | 2     |
| `apps/web`                                  | 3     |
| `packages/ui` translation and colour checks | pass  |
| `prototypes/offline-sync`                   | 8     |
| `tests` browser (Playwright)                | 7     |

`apps/api/test/reports.test.ts` checks that each dashboard figure equals the
total of its report, that amounts never reach users without
`payments.view`, branch limits, Excel output, settings validation and the
outbox events messages are made from. `tests/e2e/step5.spec.ts` switches SMS
on, makes an order ready and waits for the "Order ready" message to show as
delivered, then compares the dashboard with the reports and downloads Excel
and PDF.

### Choices made

- No SMS, WhatsApp or email company has been chosen yet (TSD checklist), so
  the only connector is `test`: it records the message as delivered and sends
  nothing. A number ending in 0000 fails, to try failure handling. A real
  company is one new class in `apps/worker/src/messages/connectors.ts` plus
  its name in `PROVIDERS` (API). Credentials will be stored encrypted in
  `message_channels.credentials_encrypted`.
- "Ready" and "cancelled" follow the whole order's status (new outbox event
  `order.status_changed`), so a customer gets one message, not one per piece.
- "Date changed" is sent when an edit after submit moves a trial or delivery
  date (`datesChanged` on `order.revised`).
- Messages go out in the shop's main language. Customers have no language
  field yet.
- The worker uses the restricted database role like the API. To know which
  shop to open next it calls three database functions that return only IDs
  (`pending_outbox_events`, `queued_messages`, `shops_for_reminders`).
- An outbox event is locked and marked processed in the same transaction as
  the messages it creates, so two workers never send it twice.
- Report amounts: the `payments` and `outstanding` reports need
  `payments.view`; other reports leave their money columns out for users
  without it. The dashboard's amounts are null for them.
- Saving a report as Excel or PDF needs `reports.export`; viewing and
  printing need `reports.view`.
- Excel files are written by a small built-in writer
  (`apps/api/src/reports/xlsx.ts`) instead of a large spreadsheet library.
- Dashboard: "Under stitching" also counts pieces in an added stage
  (`in_stage`). "Delivered" counts orders whose last piece was handed over in
  the period. "Advance payments" are payments taken before the order's first
  hand-over. Pending, stitching, trial, ready, late and trial-today figures are
  "now" and ignore the period.
- Reports are limited to 366 days at a time.
- The Owner starter role does not hold `messages.manage` (Administration
  group, step 1 decision); the Super Admin and IT Admin set up messages, and
  everyone who can open an order sees its messages.

### Decisions made without Kazim (easy to change)

Kazim was away and asked for work to continue without waiting. These were
decided by the safest option and can be changed on request:

- Counter staff starter role now holds `work.alter` (answer to the step 4
  question; applied to existing shops by the step 5 migration). The owner
  role of existing shops also gets `work.undo`.
- Message connector is `test` only until providers are chosen (above).
- Resend is allowed to users with `messages.manage` or `orders.create`.

### Not finished or known issues

- Real SMS, WhatsApp and email providers: waiting for the choice of companies
  and their accounts. Delivery reports from providers (`readStatus`) have the
  interface but no route yet, since no provider exists.
- Urdu wording of the built-in messages and the new screens needs the native
  check.

## Step 6: API clients, webhooks and the developer guide (15 Dec 2026)

### Built

- **Settings > Integrations** (`integrations.manage`): API access entries
  (API key, or client ID and secret), with scopes, optional address list and
  end date; the secret is shown once; New secret and Revoke. Webhook
  subscriptions with their signing secret shown once, on/off, and the recent
  deliveries with Send again.
- Outside systems sign in with an `X-Api-Key` header or the OAuth 2.0 client
  credentials flow at `/oidc/token` (the built-in sign-in, no other identity
  product). They use the same public API as the screens.
- Twelve scopes (`packages/rules/src/integrations.ts`), each mapped to the
  permissions staff hold, so every route checks one list. Swagger shows, on
  every route, which permissions and which scopes open it (worked out from
  `x-permissions`).
- The worker turns outbox events into webhook deliveries (one per
  subscription, never twice), POSTs them signed with HMAC-SHA256
  (`X-Signature`, `X-Timestamp`, `X-Event-Id`), and tries again after 1, 5,
  30, 120, 360 and 900 minutes.
- `docs/api/integration-guide.md` (sign-in, rules, common tasks, signature
  check), a Postman collection generated from the contract
  (`pnpm --filter @tailor/contract run postman`), and a sandbox API key for
  DEMO1 in the sample data.

### Requirements covered

API-1 to API-6 and the webhook list in the Proposal. Done-when "an outside
test app creates an order" passes: `tests/e2e/step6.spec.ts`.

### Tests (all passing at the end of step 6)

| Suite                                       | Tests |
| ------------------------------------------- | ----- |
| `packages/rules` (written first)            | 188   |
| `packages/receipts`                         | 12    |
| `packages/contract`                         | 4     |
| `apps/api` (API + database, real app)       | 155   |
| `apps/worker` (PDF needs Chromium)          | 4     |
| `apps/web`                                  | 3     |
| `packages/ui` translation and colour checks | pass  |
| `prototypes/offline-sync`                   | 8     |
| `tests` browser (Playwright)                | 8     |

`apps/api/test/integrations.test.ts` covers keys and client credentials,
scopes, the work view without `payments:read`, empty measurements without
`measurements:read`, staff-only routes, revoked, expired and rotated keys,
the address list, the rate limit, webhook address checks and replay. The
browser test makes a key and a webhook on screen, creates and submits an
order from a plain script with only the key, and checks the signature of the
`order.submitted` webhook it receives.

### Choices made

- API access acts for the whole shop (all branches). It cannot manage users,
  roles, settings or other API access; `/me` and the API access routes are
  staff only (`x-staff-only` in the contract, checked by a test).
- `measurements:read` has no permission of its own: without it, measurement
  values in answers are emptied by one filter
  (`apps/api/src/common/measurements.interceptor.ts`), and tailor slips are
  refused.
- Creating or submitting an order returns the full view with amounts, as it
  does for counter staff, because the caller sent those amounts. Reading an
  order needs `payments:read` for amounts.
- API keys are stored as a keyed hash; client secrets are stored encrypted
  (AES-256-GCM), because the sign-in library compares them itself. Webhook
  secrets are stored encrypted, because the worker signs with them.
- Creating API access is not idempotent-replayed: a stored answer would keep
  the secret.
- Rate limit: 120 requests a minute per access entry, shared across API copies
  through Redis (`API_CLIENT_RATE_LIMIT`). Over it: `429 RATE_LIMITED`.
- A key used from an address not on its list is answered like a wrong key
  (401), so the caller learns nothing about it.
- Webhook addresses must be public `https`, without user names in them. The
  worker checks the address again at connect time, so a name that later
  points inside the network is refused. `WEBHOOK_ALLOW_PRIVATE=true` turns
  both checks off, for test machines only.
- Webhook bodies carry IDs and plain facts only (no names, phones or amounts);
  receivers read the record with their own access.
- A delivery is leased (locked, attempt counted, next try pushed back two
  minutes) before the HTTP call, so a slow receiver never holds a database
  connection and a stopped worker loses nothing.

### Decisions made without Kazim (easy to change)

- The scope list and what each scope opens (table in the integration guide).
- The rate limit of 120 a minute and the retry times above.
- API access is shop-wide, not per branch.
- Webhook event names follow the Proposal, with piece events split into
  assigned, stitched, alteration requested, ready, delivered and cancelled.

### Not finished or known issues

- The webhook part of the browser test needs `WEBHOOK_ALLOW_PRIVATE=true` on
  the test machine; without it that part is skipped and noted.
- Urdu wording of the Integrations screen needs the native check.

## Step 7a: Release 1 features left from earlier steps (15 Dec 2026)

Before the load and security checks, the Release 1 requirements that earlier
steps had listed as "not built yet" were finished, because acceptance test 9
depends on them.

### Built

- **Copy a previous order** (ORD-8 to ORD-10): "Copy to new order" on the
  order page and on each garment in the customer's history, as the same
  garment or another. Altered measurements are filled in first, with a button
  for the original ones. Copied values are highlighted until "Values checked";
  submit refuses unchecked garments. The old order is never changed.
- **Customer history** (CUS-6, CUS-7): every order of the customer in every
  branch, with the labels of the form version used at the time, altered
  values and alteration requests, and no amounts. Orders of other branches
  are listed but cannot be opened.
- **Fabric photos** (ORD-3, SEC-4): per piece on the order page, taken with
  the phone camera or chosen from files, with a short note. Location and other
  hidden picture data are removed before storing; photos open only through
  five-minute links.
- **Scan receipt** (CUS-5): reads the receipt QR code with the camera where the
  browser can (Chrome, Edge, Android), or the receipt number can be typed.

### Tests

`packages/rules/test/copy.test.ts` (5, written first),
`apps/api/test/copy-history.test.ts` (8) and the browser test
`tests/e2e/step7.spec.ts` ("a repeat order is copied in under two minutes
with a new number", acceptance test 9). All suites pass: rules 193, API 163,
browser 9.

### Choices made

- Copying matches fields by key on the same garment and only by field links on
  another garment (TSD). Photos are never copied.
- Charges are copied only for the same garment from an order of the user's own
  branches; otherwise the charge starts at 0, so no amount leaks between
  branches.
- Dates, discount and advance are not copied: they belong to the new order.
- The copy mark is kept on the line (`order_lines.copy_source`) so it survives
  saving a draft and coming back to it.
- Fabric photos are set after submit, on the piece, because pieces exist only
  from submit (ORD-3 makes the photo optional).
- Picture data is removed by reading the file's own blocks (JPEG APP1/APP13
  and comments, PNG text and eXIf chunks, WebP EXIF and XMP), without
  re-encoding and without a new image library.

### Decisions made without Kazim (easy to change)

- Uploading a fabric photo needs `orders.create` or `orders.edit.details`.
- Copying an order from another branch is allowed (customers are shared), but
  its charges are not carried over.

## Step 7b: load, security and print checks (15 Dec 2026)

Only the parts of step 7 that can be tested without the shop are done here.
The pilot, the outside security test and printer checks need people and
hardware.

### Load test (`pnpm test:load`, tests/load/load.mjs)

Creates a separate LOAD shop with 100,000 customers and 50 API keys, then
runs 32 searches and 50 submits at the same moment, and checks the numbers
come out as L/0001 to L/0050 with no gaps or repeats.

| Check                        | Limit              | Dev, 1 API copy | Production mode, 2 API copies |
| ---------------------------- | ------------------ | --------------- | ----------------------------- |
| Customer search (slowest)    | 1 s                | 0.20 s          | 0.34 s                        |
| 50 submits at once (slowest) | 2 s                | 2.1 s (fail)    | 1.9 s (pass)                  |
| Receipt numbers              | no gaps or repeats | pass            | pass                          |

Honest note: the submit check passes only with the production layout from
the TSD (two API copies, production mode), and only just, on a shared
4-core test machine. One submit alone takes about 60 ms; the time is spent
waiting in line, because every submit of a branch must take the next number
in turn. This must be measured again on the real server before go-live.

Changes made for it:

- Submit now checks the advance payment and records it before taking the
  receipt number, so the number row stays locked for as short a time as
  possible.
- The database connection pool size is a technical setting,
  `DATABASE_POOL_SIZE` (default 20).
- Starter forms filtered fields by shop only through row security; the
  migration account bypasses it, so the filter is now explicit.

### Security self-check

docs/security-self-check.md lists what was checked. apps/api/test/security.test.ts
proves that a user of another shop with every permission gets 404 on every
`{id}` read in the contract, that SVG and HTML uploads are refused, that
files over 10 MB are refused and that fake or altered tokens are refused.
The web server now sends security headers and a content security policy
(deploy/nginx/security-headers.conf and app-csp.conf).

### Print checks

The worker PDF tests now cover the English slip on A5 as well. Setting
`PRINT_SAMPLES_DIR` writes sample PDFs for a person to check on paper.

### Acceptance tests

docs/acceptance-tests.md maps each of the 10 BRD acceptance tests to the
automated test that covers it, and says which parts still need a person.

### Decisions made without Kazim

- Pool size default 20 per API copy (PostgreSQL default allows 100 connections).
- Content security policy allows only this site's own scripts. Inline styles
  stay allowed because some screens set style attributes.
- Camera is allowed for this site only (QR scan page); microphone and
  location are turned off.

### Still needs Kazim or the shop

- Load test again on the real server.
- Outside security tester.
- Printing the A5 samples on the shop's printer and approving them.
- Checking that the worker image's Chromium works (the sandbox could not
  download Alpine packages).

## Final check against the BRD (15 Dec 2026)

Every BRD requirement ID was compared with the code, tests and documents.
Gaps found and fixed:

- **No automatic checks on GitHub** (TSD release process step 1, API-6).
  Added `.github/workflows/checks.yml`: formatting, lint, build, type checks,
  generated contract types must match `openapi.yaml`, all unit and API tests
  against a real database, and `pnpm audit` on production dependencies.
- **Dependency scan found one high issue**: an old `effect` package pulled
  in by Prisma's command-line tool. Forced the fixed release with a pnpm
  override.
- **Sign-in behind a load balancer**: Nginx replaced the load balancer's
  `X-Forwarded-Proto: https` with `http`, so secure sign-in cookies would
  have failed in production. Nginx now passes the incoming value on. New
  setting `TRUST_PROXY_HOPS` (1 for Nginx alone, 2 behind a load balancer)
  keeps per-address limits and API client address lists using the real
  client address.
- **HTTPS only** (SEC-2): the web server sends `Strict-Transport-Security`.
- **Health checks on every container** (TSD monitoring): `web` now answers
  `/health/live` and `/health/ready`.
- **One request ID from the screen** (TSD tracing): the web app sends
  `X-Request-Id` with every call.
- **Backups and restore** (PRF-3): docs/operations.md covers the Docker
  commands, production layout, backups, the quarterly restore test and
  alerts. Backups themselves are set up on the managed cloud services.
- **Phones** (PRF-4): on a phone the customers, orders and delivery lists made
  the whole page scroll sideways. Wide lists now scroll inside their own box.
  tests/e2e/phone.spec.ts checks 13 screens at phone width in Urdu.

### Decisions made without Kazim

- Message providers stay switched off for now (Kazim: no accounts yet). All
  channels start off and every order function works without them.
- `TRUST_PROXY_HOPS` default 1; production behind a load balancer sets 2.

### Still needs a person

- Urdu text review and printer check (Kazim, later).
- Safari and Edge on real phones and tablets (only Chromium was available).
- Outside security tester, load test on the real server, worker image
  Chromium check, pilot.

## Windows start fix (16 Dec 2026)

Problem: on a Windows clone, `docker compose up` stopped with
`tailor-postgres-1 exited (126)`. Git converted the database set-up script to
CRLF, and Linux read its first line as `/bin/sh\r` ("bad interpreter").
Reproduced here with a CRLF copy of the script.

Choices:

- `.gitattributes` forces LF for all text files, so new clones are right
  whatever `core.autocrlf` says.
- The database set-up is now `deploy/postgres/init-roles.sql`, using psql's
  `\getenv` for the passwords. No shell involved, so line endings cannot break
  it. It stops with a clear message if a password is missing.
- The storage container strips CR from its start script before running it.
- `deploy/init-env.mjs` writes `.env` with LF even from a CRLF example file.
- Checked: the SQL file and the storage script both start cleanly from CRLF
  copies, and the roles, ownership and grants match the old script.
- Windows steps (clear the half-made volume, refresh old CRLF files, free
  ports) are in `docs/operations.md`.

## Offline sync prototype (Release 2 preparation)

Shows that devices working offline with UUID v7 IDs, an outbox and
idempotency keys lose nothing and create no duplicates on a network that drops
requests and answers. Also shows that a pull cursor based only on sequence
skips rows when transactions commit out of order, and that holding the cursor
below the oldest open write fixes it (review item I13). In PostgreSQL this
maps to `pg_snapshot_xmin(pg_current_snapshot())`.

## Step 7 pilot preparation (16 Dec 2026)

### Changes

- Updated the OpenAPI descriptions first and regenerated the contract types.
  The submission response includes the issued number, pieces and totals.
  Printing runs separately. Both receipts repeat their number on every page.
- PRF-2, NUM-2, ORD-6 and PAY-5. The initial local load run took up to
  2,126 ms for submission, above the limit. A repeat took 1,847 ms.
  Submission now loads the pieces, payment and display context before taking
  the branch number lock. One update saves the totals and booking details.
  Number allocation, revision, audit and outbox remain in the same transaction.
  The 50-order regression checks each response against its own draft.
- RCP-1 to RCP-4 and SHP-6. Worker tests read both kinds of PDF in both
  languages, check the size and number on every page, count all 48 fractions
  on each tailor slip and check the customer balance. CI enables these checks.
  See docs/acceptance-tests.md for reproducing the samples.
- PRF-4. Chromium checked 13 screens at widths of 390, 768 and 1280 pixels
  in English and Urdu, including direction and horizontal overflow.

### Local verification

One API process, PostgreSQL 17 and a running worker. Each load run used a new
shop with 100,000 customers, 32 searches and 50 simultaneous submissions.

| Run | Slowest search (PRF-1) | Slowest submit (PRF-2) | Numbers (NUM-2) |
| --- | ---------------------- | ---------------------- | --------------- |
| 1   | 626 ms                 | 948 ms                 | L/0001–L/0050   |
| 2   | 63 ms                  | 999 ms                 | L/0001–L/0050   |
| 3   | 149 ms                 | 947 ms                 | L/0001–L/0050   |

- 406 distinct passing tests across the runs. Rules 193, API 167, contract
  4, receipts 12, web 3, worker 8 including the expanded PDF rerun, browser
  11 and offline prototype 8. Includes yearly restart (NUM-4), receipt
  permissions and reprints (RCP-5, RCP-6), and existing isolation, encryption,
  audit and file access checks (SEC-1 to SEC-4). Build, lint, formatting,
  type checks and production dependency audit passed.
- PRF-3 partial. A local PostgreSQL dump and restore into a separate database
  took 3 seconds. The restored database held 200,051 customers, 308 orders,
  190 payments and 34 tables with forced row security. The application role
  saw zero customers without a shop context.
- Used the repository SQL directly for local setup after a container file
  permission issue and a blocked Prisma engine download. The web app, API
  and worker ran locally. A fresh full Compose build remains unverified.

### Still open before acceptance

Repeat load checks on the target deployment. Verify daily backups, recovery
within 15 minutes of the chosen data point, and a timed full restore including
files and keys. Complete the outside security review, Edge and Safari checks,
Urdu and starter field review, shop printer comparison and all ten pilot tests
with staff. No live messaging accounts were used.

## Release 1 audit and shop installation trial (17 Dec 2026)

Branch `release-1/step-7-qa`. Application checkpoints `04a3b19` and
`47575a9`. The [requirements audit](release-1-audit.md) maps all 110
numbered BRD conditions to implementation, test evidence and remaining
checks. Use [shop installation](shop-install.md) for a fresh local trial.
The development profile includes sample data.

### Changes

- Updated OpenAPI and the generated client contract. Restricted order,
  copy, submit, payment, audit and replay responses by current access.
  Checked tenant and upload purpose for image fields. Covered ORD-1,
  PAY-1 and PAY-2, RCP-1 and RCP-2, API-6 and SEC-1 through SEC-4.
- Added receipt date format, footer, separate language defaults, form
  image capture and print handling. Cached documents vary with receipt
  content. Checked SHP-1, SHP-6, FRM-3 and RCP-3 through RCP-6.
- Added a separate local Docker profile without sample accounts. It uses
  generated secrets, a one-time interactive administrator setup, a migration
  ledger, persistent volumes and two monitored backup jobs. Production
  denies private webhook targets. Fixed static file permissions and worker
  shutdown after printing. Backup folders are excluded from source checks.

### Verification

- 413 distinct automated checks passed across the full run and updated
  worker and browser runs. Rules 193, API 171, receipts 14, worker 9,
  contract 4, web 3, browser 11 including signed webhook delivery, plus
  8 separate offline prototype checks outside Release 1.

- Build, lint, type checks, formatting with protected backups excluded,
  generated contract comparison and production dependency audit passed.
  The PostgreSQL driver warns about concurrent queries on one client.
  Review before upgrading to pg 9. The web build reports a chunk size warning.
- Load run on development hardware with 100,000 customers. Slowest of 32
  searches was 290 ms (PRF-1). Slowest of 50 simultaneous submissions was
  1,148 ms (PRF-2). Numbers L/0001 through L/0050 had no gaps or repeats
  (NUM-2). The rules and API suites cover the annual restart (NUM-4).
- Built the shop images with local network proxy and certificate settings.
  Verified eight healthy services and successful migrations on fresh and
  repeated starts. Created an administrator, a shop, a branch and counter
  staff. Checked forced password changes and menu permissions (ACC-3,
  ACC-9). Submitted order MB/001 in the browser with three pieces, 4,000
  total, 1,000 paid and 3,000 outstanding. Checked A5 customer and tailor
  PDFs in both languages and reopened the order after restarting Docker
  services. The final web stage and compiled worker change were tested
  separately in Docker. The worker stopped on SIGTERM after rendering.
- PRF-3 local drill. Restored PostgreSQL into an isolated database and
  checked order totals, payment and zero rows with no shop selected.
  Restored a second stack on the same host from the dump, original keys
  and file backup in under two minutes. Both copied objects passed byte
  comparison. Sign-in and receipt retrieval succeeded. A different port
  changed the QR destination and PDF bytes. Extracted text matched.

### Before live use

The single-computer profile is for supervised testing. Release 1 specifies
managed data services and replicated API and web instances. Verify HTTPS,
external secrets, monitoring, continuous log archiving and off-site file
versioning in that environment. Repeat load and recovery on target hardware
with a 15-minute recovery point and four-hour restore target. Complete the
independent security review, native Urdu and tailor field review, real
printer, device and browser checks and ten shop scenarios in both languages.
Messaging remains on the test provider. Obtain approval for the staged build
before live deployment.

## Shop operations guide

- Added a [50-step illustrated guide](guide/README.md) and a
  [54-page printable PDF](Fintizan-Shop-Guide.pdf). The installation guide
  now points to main for new checkouts and updates.
- Captured the running application with fictional records. Traced NT/001
  through submission, stitching, collection, alteration and second delivery.
  Verified the three payments total PKR 1,700. Copied the altered measurements
  to NT/002 and cancelled the repeat before stitching.
- Checked the screenshot references, PDF step sequence and navigation.
  Physical print testing remains with the shop. No live customer messages
  or external integrations were used.

## Urdu shop operations guide

- Added the [Urdu edition](Fintizan-Shop-Guide-Urdu.pdf) with the same 54 pages
  and 50 steps as the English guide. Captured the Urdu interface in a separate
  training shop and kept installation commands and receipt numbers left to right.
- Verified page layout, embedded Urdu fonts, illustrated steps and PDF
  navigation. The English edition remains available.

## Windows x64 evaluation installer

- Added a Windows service and desktop shortcut for the same Release 1 web,
  API and worker applications. Existing Docker and hosted configurations
  retain their storage defaults. No public API contract changes were needed.
- The host keeps PostgreSQL, the queue, files and backups locally. The
  administrator can select local access, private LAN HTTPS or Tailscale
  Serve. See [Windows setup and recovery](windows.md).
- [Windows Server 2025 verification](https://github.com/musanikazim/tailor/actions/runs/50089976346)
  passed silent installation, Edge sign-in, shop and counter setup, a
  three-piece order, balance and English customer and Urdu tailor PDF
  checks. The order survived service restart, same-build reinstall and
  a local backup restore.
- Local checks passed for 404 automated tests including eight offline
  prototype checks, 11 browser scenarios and two Windows gateway tests.
- The evaluation installer is unsigned. Before wider distribution, review
  bundled licenses, sign the installer and verify interactive Windows 11
  installation, actual multi-device networking, power loss recovery and
  migration between distinct versions. Windows maintenance dialogs are in
  English. The shop application retains English and Urdu.

## Shop setup and Windows installer follow-up

- Fixed NUM-1 for new branches. An empty successful response now opens
  the first receipt series form. A failed request offers a retry and
  prevents saving until the configuration has loaded.
- Shop users land on Dashboard. Existing permissions govern business
  figures and amounts. Other users see their branch and shortcuts to
  authorized actions. Platform administration remains separate.
- Added an English and Urdu copy action for temporary shop passwords
  with manual instructions when clipboard access is unavailable.
- Added a suit icon, illustrated setup pages, a choice of installation
  folder for new installations, elapsed time during extraction and startup,
  and a selectable first password on the final page. Updates reuse the
  registered service path. See [Windows instructions](windows.md).
- Verified 404 automated checks, two Windows gateway checks and 13 browser
  scenarios including first-time numbering, recovery from a failed read,
  and the administrator and owner landing screens.
- Messaging remains on the test provider for SMS, WhatsApp and email.
  Test delivery statuses are simulated. Live credentials are unsupported.
- [Windows Server 2025 tests](https://github.com/musanikazim/tailor/actions/runs/50106696996)
  passed in both the default and custom folders. Each run checked the
  desktop icon reference, password copying, first numbering setup through
  the browser, order and receipt verification, service restart, same-build
  reinstall and local restore. Windows 11 interactive setup and upgrading
  an existing installation from the earlier build remain unverified.

## Windows drive selection and initial credentials

- A drive selection uses a dedicated Fintizan Tailor subfolder. Nested
  destinations are accepted with checks for unsafe links, writable service
  paths and unrelated files. Setup checks Windows permission support on
  fixed volumes. An active service retains its registered path.
- The first sign-in file includes the platform username and a unique
  temporary password. Setup shows the file location. The next service
  start after the password change removes the file.
- Shop administrators can copy the temporary password on user creation
  and reset. The platform and shop dialogs use the same English and Urdu
  controls. All 13 browser scenarios passed, including both clipboard
  checks and sign-in with the reset password.
- [Windows verification](https://github.com/musanikazim/tailor/actions/runs/50129339066)
  passed all five silent installation cases on Windows Server 2025.
  Cases covered the default folder, custom folder, nested second volume,
  drive-only selection and ReFS. Each verified initial credentials, order
  persistence, same-build reinstallation and restore. The interactive
  Windows 11 folder picker remains a manual check.

## Optional yearly restart and branch selection

- NUM-1 and NUM-4 allow both `{YYYY}` and `{YY}` with either restart
  setting. The preview and first submission use the shop's calendar year.
  With restart off, the next counter value carries forward. With restart
  on, the configured start is used. Both modes skip previously issued
  numbers. Changing only the checkbox preserves the counter.
- ORD-1 and ORD-8 use the branch displayed in the current tab. Missing
  branch access blocks new drafts, submission and copying, with a bilingual
  explanation. Staff can refresh assignments without losing their order.
  Administrators see a warning for users with no branches selected.
- 410 automated checks passed, including concurrent rollover with both year
  tokens and both policies. Two gateway tests and 13 browser scenarios
  passed. The order scenario simulated a missing branch, refreshed access
  and submitted the existing form. Lint, type checks and build passed.
- All five [Windows installation checks](https://github.com/musanikazim/tailor/actions/runs/50131738794)
  passed with a year suffix and continuous numbering, including the
  browser submission, service restart, reinstallation and restore.

## Shared work, phone layouts and Windows package 267a3f9

- WRK-1 through WRK-8. Each submitted piece is available to eligible branch
  tailors. Accept work starts stitching and records the worker. An explicit
  assignment reserves a piece. Counter staff share orders in their branches.
  Counters can handle a fitting or send it to a qualified branch colleague.
  Approval or an alteration returns the piece to the original tailor. They
  can accept, forward to another tailor or release it to the branch team.
  Without a fitting or extra stage, one action records completion and readiness.
- Counter and delivery staff can collect the balance and deliver. A single
  ready garment requires no checkbox. Multiple ready pieces keep individual
  selection. Open work, order and handover screens refresh automatically.
- RCP-1. Customer receipt bank details keep line breaks. A5 PDF text extraction
  confirmed four separate bank lines in both language modes.
- PRF-4. Updated phone navigation, work cards, forms, touch targets and delivery
  rows. The same application changes apply to rebuilt Docker and cloud services.
- 417 automated checks passed, including 180 API tests and 8 separate offline
  prototype tests. Both gateway tests passed. All 19 Chromium scenarios passed,
  including phone measurement entry, trial return through handover and 15
  screens at 390, 768 and 1280 pixels in English and Urdu. Build, lint, type
  checks, tracked-file formatting and regenerated contract checks passed.
- [Windows verification](https://github.com/musanikazim/tailor/actions/runs/50358084465)
  passed for default, custom, second drive, drive root and ReFS installations.
  Checks include the company and product in the EXE, publisher in Installed
  Apps, the first sign-in shortcut, service restart, reinstall and restore.
  Start → Fintizan first sign-in opens the per-installation credentials with
  administrator approval. The distributable contains no shared password.
- [Windows evaluation package](https://github.com/musanikazim/tailor/releases/tag/windows-267a3f9)
  includes the installer, first sign-in instructions, both 59-page business
  guides and checksums. Back up before upgrading and retain the existing path.
  Windows security prompts may still display Unknown publisher. Signing,
  physical phones over a live Tailscale connection, camera and printer checks,
  real messaging providers and shop acceptance remain outside this verification.
- [Main checks](https://github.com/musanikazim/tailor/actions/runs/50358730039)
  passed including Docker migration and production dependency checks.
  [Publication](https://github.com/musanikazim/tailor/actions/runs/50359464181)
  verified the installer revision and tag, extracted the assembled archive and
  checked every file. The published ZIP and checksum file digests agree.

## Local changes pending shop testing

- PAY-1, PAY-8 and ORD-7. At handover, staff with permission to edit charges
  can discount some or all of the remaining balance within the active charge
  limit. A reason is required. The revision and handover save together.
  Cash collected does not increase when the shop grants a discount.
- Counter and Delivery starter roles allow delivery on credit with a reason.
  The upgrade applies the default to unmodified starter roles only. Edited
  roles keep their shop-specific permissions.
- WRK-8, REP-2 and REP-4. Partly delivered now means garments remain.
  Completed deliveries distinguish part payment, no payment and refund due.
  The upgrade reclassifies existing handovers without changing financial data.
- Local verification passed 195 rules tests, 76 API tests, four contract tests
  and three browser scenarios. Verified the upgrade on an isolated database
  and checked English and Urdu translation coverage, palette and types.
  No release or installer has been created for these changes.

### Tailor dashboard, repeat orders and garment prices · 19 December 2026

- WRK-1, WRK-2 and WRK-4. The tailor dashboard counts distinct orders and
  individual pieces in the selected branch. Completed work uses the latest
  ready event for pieces currently ready or delivered. Filter by this month,
  the last 30 days, all time or an inclusive custom range in the shop time zone.
  Reopened pieces return to active work until ready again.
- Before acceptance, the tailor sees the garment and piece number with the
  receipt, customer and due date. Acceptance reveals the measurements and
  instructions. A manual start for a selected branch tailor reserves the piece.
  Legacy name-only work stays out of the shared queue. Staff can explicitly
  assign it to a login. No historical identity was inferred during the upgrade.
- ORD-8 to ORD-10 and CUS-6. New order offers the selected customer's five
  most recent submitted orders. Show more opens searchable history. Copying
  still requires staff to check measurements before submission.
- PAY-1. Apply migration 20261219000200_garment_charges before running the
  updated application. Forms managers and authorized charge editors can set
  one price per garment type per shop. Configured prices apply to new orders,
  copies and open drafts. Counter staff use Discount for concessions. Submitted
  receipts retain their amounts. Prices use integer paisa and decimal strings.
- The diagram responds to all 58 starter measurements across seven forms.
  Paired garments have separate outlines. This is an illustrative preview.
- Local checks passed 185 API, 195 rules, 4 contract and 3 web tests plus
  11 browser scenarios from steps 4 and 7. The phone trial was rerun with
  delivered-history and custom date assertions. Type checks, changed-file
  lint, 939 bilingual entries and palette checks passed. No installer,
  release or remote update was made for this work.

### Staff wages and individual tailor slips · 19 December 2026

- Shop-requested addition beyond the original Release 1 scope. Apply
  20261219000300_staff_wages for new and existing databases. Unchanged
  Super Admin and Owner starter roles receive wages.manage. Edited roles
  keep their permissions. Wage managers can see the whole shop. Grant
  wages.view_own to let a staff member read only their own pay statement.
  Both operations require a signed-in staff account.
- Staff wages shows the month’s opening balance, net earnings, payments
  and outstanding balance for the team or one employee. My wages shows
  the employee’s own ledger. The shop calendar controls work dates.
  Amounts use integer paisa and decimal strings.
- Mark day worked once per worked date at the applicable daily rate.
  Per-garment pay requires a linked worker and a configured garment rate.
  The ready transition posts one earning per piece. Further alterations
  do not create a second automatic payment. Rate edits do not rewrite
  posted entries. Use a documented correction for old or missed earnings.
  Payments above the current balance are refused. A payment records money
  already paid outside the application.
- ORD-3, WRK-1, RCP-2. Accepted work shows the piece's attached fabric
  photo and note. View tailor slip returns only the current assignee’s
  piece, including measurements, instructions and available images.
  The personal slip omits bank details and amounts. It does not grant
  access to the full order or the other garments on a shared receipt.
