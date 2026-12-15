# Security self-check (step 7)

The TSD asks for sign-in, access between shops, uploads and webhooks to be
"checked by someone outside the build team". This is the build team's own
check, done first so the outside tester starts from a known state. It does
not replace the outside test.

Automatic checks run with `pnpm test` on every change. "By hand" items were
checked on the development stack on 15 Dec 2026.

## Sign-in and sessions

| Check                                                                      | How                                                             |
| -------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Same answer for unknown shop, user or password                             | API `sign-in.test.ts` (ACC-1)                                   |
| Lockout after 5 failures, even for the right password; Super Admin unlocks | API `sign-in.test.ts` (ACC-2)                                   |
| Sign-in attempts limited per address                                       | `SIGN_IN_RATE_LIMIT`; per API copy (open item, see progress.md) |
| First sign-in and reset force a new password; weak passwords refused       | API `sign-in.test.ts` (ACC-3), rules `password.test.ts`         |
| Password reset and shop block end existing sessions                        | API `sign-in.test.ts` (ACC-3, ACC-12)                           |
| Two-step sign-in when required                                             | API `sign-in.test.ts` (ACC-4)                                   |
| Made-up or altered tokens refused                                          | API `security.test.ts`                                          |
| Passwords stored with Argon2id; no fixed default passwords                 | Code review; seed passwords are random                          |
| Refresh token only in an HttpOnly cookie                                   | Code review (`auth` module)                                     |

## Access between shops (SEC-1)

| Check                                                                                                    | How                                                                          |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Every table with `shop_id` has forced row security and a policy                                          | API `shop-separation.test.ts`, checks the database catalogue                 |
| With no shop chosen the application role sees nothing                                                    | API `shop-separation.test.ts`                                                |
| Every read route with an ID answers 404 for another shop's ID, to a Super Admin holding every permission | API `security.test.ts`, sweeps the whole contract, so new routes are covered |
| Changes and links to another shop's records refused                                                      | API `shop-separation.test.ts`                                                |
| Audit log cannot be changed or deleted by the application                                                | API `shop-separation.test.ts` (SEC-3)                                        |
| Platform Admin cannot read shop data; shop users cannot use the Platform API                             | API `sign-in.test.ts`, `shop-separation.test.ts`                             |
| API clients act only in their own shop, within their scopes                                              | API `integrations.test.ts`                                                   |

## Permissions and amounts

| Check                                                                                        | How                                                                                                     |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Every protected operation refuses a user without permission, and everything refuses no token | API `access.test.ts`, sweeps the contract                                                               |
| Code and contract list the same permissions                                                  | API `contract.test.ts`                                                                                  |
| No amount in any work view, tailor slip, history or webhook                                  | API `orders.test.ts`, `reports.test.ts`, `copy-history.test.ts`, `integrations.test.ts`; receipts tests |

## Uploads

| Check                                                                                 | How                                                      |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Only real JPEG, PNG and WebP, judged by the bytes, not the name or type               | API `security.test.ts` (SVG and HTML refused)            |
| At most 10 MB                                                                         | API `security.test.ts`; nginx `client_max_body_size 11m` |
| Location and camera data removed from fabric photos                                   | API `copy-history.test.ts`                               |
| Files open only through signed links that stop after 5 minutes; altered links refused | API `copy-history.test.ts`, `shop-separation.test.ts`    |
| Files served with `nosniff` and their own image type                                  | Code (`settings.controller.ts`)                          |

## Webhooks

| Check                                                                        | How                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------- |
| Only public `https` addresses, no user names in them                         | API `integrations.test.ts`                         |
| Address checked again when sending (no DNS rebinding to inside addresses)    | Worker `webhooks.ts`, `publicOnlyLookup`           |
| Signed with HMAC-SHA256 over time and body; signature verified by a receiver | Worker `webhooks.test.ts`; browser `step6.spec.ts` |
| No names, phones or amounts in webhook bodies                                | Browser `step6.spec.ts`                            |
| Signing secrets stored encrypted, shown once                                 | Code; API `integrations.test.ts`                   |

## Browser and transport

| Check                                                                            | Result                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clickjacking: `X-Frame-Options: DENY` and `frame-ancestors 'none'` on every page | **Fixed in this step.** nginx dropped the security headers on the app's own pages (a location with its own `add_header` loses the server's). Headers now come from `deploy/nginx/security-headers.conf`, included everywhere |
| Content Security Policy on the app                                               | **Added in this step** (`deploy/nginx/app-csp.conf`): scripts only from the same address, no inline scripts                                                                                                                  |
| Camera allowed only for this site (receipt scan, fabric photos)                  | `Permissions-Policy` header                                                                                                                                                                                                  |
| HTTPS and HSTS                                                                   | Set at the cloud load balancer in front of nginx (TSD). Not testable on the development stack                                                                                                                                |

## Found and fixed during this check

1. Security headers missing on the web app's pages (above).
2. No Content Security Policy (above).
3. The starter forms looked up field IDs without a shop filter, which only
   worked under row security. With the migration role (seed, load test) a
   second shop could get links to the wrong shop's fields. Now filtered by
   shop as well.

## For the outside tester

- Start from `docs/api/integration-guide.md` and the sandbox key in
  `sample-credentials.txt` (`pnpm db:seed`).
- Accounts for two shops (DEMO1, DEMO2) with every starter role are in the
  same file.
- Areas worth most attention: the sign-in pages under `/oidc/`, file links,
  webhook addresses, and the copy and history routes added in step 7.
